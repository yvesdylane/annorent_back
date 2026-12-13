import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import fs from 'node:fs';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';
import { LocalStorageService } from '../storage/localStorageService.js';
import { BA_JOIN, UNIT_VISIBLE } from '../common/visibility.js';

/** 360° photos from consumer cameras are large; regular photos stay at 10 MB. */
const MAX_SCENE_BYTES = 40 * 1024 * 1024;
const SCENE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
export const TOUR_STATUSES = ['missing', 'draft', 'published', 'all'] as const;

export interface SceneLink {
  to: string;
  yaw: number;
  pitch: number;
}

/**
 * Virtual tours (issue #71): admins upload one 360° photo per room of a home
 * or hotel room, link the rooms with arrows and publish. Free for owners; a
 * listing without a tour is never blocked.
 */
@Injectable()
export class ToursService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: LocalStorageService,
    private readonly email: EmailService,
  ) {}

  /** Every listing (home or hotel room) with where its tour stands. */
  async list(status = 'all') {
    if (!TOUR_STATUSES.includes(status as any)) throw new BadRequestException('status must be missing, draft, published or all');
    const filter =
      status === 'missing' ? 'WHERE ut.unit_id IS NULL OR scenes.count = 0'
      : status === 'draft' ? 'WHERE ut.published_at IS NULL AND scenes.count > 0'
      : status === 'published' ? 'WHERE ut.published_at IS NOT NULL'
      : '';
    const r = await this.db.query(
      `SELECT ru.unit_id, ru.name AS unit_name, ru.unit_type, p.property_id, p.name AS property_name, p.property_type, p.city, p.area,
              o.name AS owner_name, o.email AS owner_email,
              COALESCE(scenes.count, 0)::int AS scene_count, ut.published_at,
              CASE WHEN ut.published_at IS NOT NULL THEN 'published' WHEN COALESCE(scenes.count, 0) > 0 THEN 'draft' ELSE 'missing' END AS tour_status,
              (SELECT m.media_id FROM public.media m WHERE m.type = 'photo' AND m.status = 'ready' AND (m.unit_id = ru.unit_id OR m.property_id = ru.property_id)
                 ORDER BY (m.unit_id IS NULL), m.position, m.created_at LIMIT 1) AS cover_media_id
       FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       JOIN public.users o ON o.user_id = ba.user_id
       LEFT JOIN public.unit_tours ut ON ut.unit_id = ru.unit_id
       LEFT JOIN LATERAL (SELECT COUNT(*)::int AS count FROM public.tour_scenes s WHERE s.unit_id = ru.unit_id) scenes ON true
       ${filter ? filter + ' AND' : 'WHERE'} ru.archived_at IS NULL
       ORDER BY (ut.published_at IS NOT NULL), p.name, ru.name`,
    );
    return r.rows;
  }

  /** The tour with all its rooms, for admins. */
  async get(unitId: string) {
    const unit = await this.unit(unitId);
    const tour = (await this.db.query(`SELECT * FROM public.unit_tours WHERE unit_id = $1`, [unitId])).rows[0];
    return { ...this.header(unit, tour), scenes: await this.scenes(unitId) };
  }

  async addScene(unitId: string, name: string, file: Express.Multer.File | undefined) {
    await this.unit(unitId);
    if (!file) throw new BadRequestException('A 360° photo is required');
    if (!name?.trim() || name.trim().length > 60) throw new BadRequestException('Give the room a name (up to 60 characters)');
    const uploaded = await this.storage.uploadFile({ file, subdir: `tours/${unitId}`, maxSizeBytes: MAX_SCENE_BYTES, allowedMimeTypes: SCENE_TYPES });
    await this.db.query(`INSERT INTO public.unit_tours (unit_id) VALUES ($1) ON CONFLICT (unit_id) DO NOTHING`, [unitId]);
    const media = await this.db.query(
      `INSERT INTO public.media (unit_id, type, storage_key, status, position) VALUES ($1, 'tour_3d', $2, 'ready', 0) RETURNING media_id`,
      [unitId, uploaded.relativePath],
    );
    await this.db.query(
      `INSERT INTO public.tour_scenes (unit_id, media_id, name, position)
       VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position) + 1, 0) FROM public.tour_scenes WHERE unit_id = $1))`,
      [unitId, media.rows[0].media_id, name.trim()],
    );
    return this.get(unitId);
  }

  async updateScene(unitId: string, sceneId: string, dto: { name?: string; position?: number; startYaw?: number; links?: SceneLink[] }) {
    await this.scene(unitId, sceneId);
    const sets: string[] = [];
    const values: unknown[] = [];
    const set = (col: string, v: unknown) => {
      values.push(v);
      sets.push(`${col} = $${values.length + 2}`);
    };
    if (dto.name !== undefined) {
      if (!dto.name.trim() || dto.name.trim().length > 60) throw new BadRequestException('Give the room a name (up to 60 characters)');
      set('name', dto.name.trim());
    }
    if (dto.position !== undefined) set('position', dto.position);
    if (dto.startYaw !== undefined) set('start_yaw', dto.startYaw);
    if (dto.links !== undefined) {
      const ids = new Set((await this.scenes(unitId)).map((s) => s.scene_id));
      for (const l of dto.links) {
        if (l.to === sceneId) throw new BadRequestException("A room can't link to itself");
        if (!ids.has(l.to)) throw new BadRequestException('Links must point to rooms of the same tour');
      }
      set('links', JSON.stringify(dto.links.map((l) => ({ to: l.to, yaw: l.yaw, pitch: l.pitch }))));
    }
    if (sets.length) {
      await this.db.query(`UPDATE public.tour_scenes SET ${sets.join(', ')}, updated_at = now() WHERE unit_id = $1 AND scene_id = $2`, [unitId, sceneId, ...values]);
    }
    return this.get(unitId);
  }

  async removeScene(unitId: string, sceneId: string) {
    const scene = await this.scene(unitId, sceneId);
    const media = (await this.db.query(`SELECT storage_key FROM public.media WHERE media_id = $1`, [scene.media_id])).rows[0];
    await this.db.query(`DELETE FROM public.media WHERE media_id = $1`, [scene.media_id]); // cascades to the scene
    // Drop arrows that pointed to it, and the start room if it was this one.
    await this.db.query(
      `UPDATE public.tour_scenes SET links = COALESCE((SELECT jsonb_agg(l) FROM jsonb_array_elements(links) l WHERE l->>'to' <> $2), '[]'::jsonb)
       WHERE unit_id = $1`,
      [unitId, sceneId],
    );
    await this.db.query(`UPDATE public.unit_tours SET start_scene_id = NULL WHERE unit_id = $1 AND start_scene_id = $2`, [unitId, sceneId]);
    const left = await this.db.query(`SELECT COUNT(*)::int AS n FROM public.tour_scenes WHERE unit_id = $1`, [unitId]);
    if (left.rows[0].n === 0) await this.db.query(`UPDATE public.unit_tours SET published_at = NULL WHERE unit_id = $1`, [unitId]);
    if (media) {
      try {
        fs.rmSync(this.storage.getAbsolutePath(media.storage_key), { force: true });
      } catch {
        /* the row is gone; a leftover file is harmless */
      }
    }
    return this.get(unitId);
  }

  async publish(unitId: string, adminId: string, startSceneId?: string) {
    const unit = await this.unit(unitId);
    const scenes = await this.scenes(unitId);
    if (!scenes.length) throw new BadRequestException('Add at least one room before publishing');
    if (startSceneId && !scenes.some((s) => s.scene_id === startSceneId)) throw new BadRequestException('The start room must belong to this tour');
    const before = (await this.db.query(`SELECT published_at FROM public.unit_tours WHERE unit_id = $1`, [unitId])).rows[0];
    await this.db.query(
      `UPDATE public.unit_tours SET published_at = COALESCE(published_at, now()), published_by = $2, start_scene_id = $3, updated_at = now() WHERE unit_id = $1`,
      [unitId, adminId, startSceneId ?? scenes[0].scene_id],
    );
    if (!before?.published_at) {
      await this.email.sendNotification(
        unit.owner_email,
        'A 3D tour was added to your listing',
        `Hello ${unit.owner_name},\n\nAnnorent added a 360° virtual tour to ${unit.unit_name} · ${unit.property_name}. Guests can now walk through it from the listing page, free of charge.`,
      );
    }
    return this.get(unitId);
  }

  async unpublish(unitId: string) {
    await this.unit(unitId);
    await this.db.query(`UPDATE public.unit_tours SET published_at = NULL, updated_at = now() WHERE unit_id = $1`, [unitId]);
    return this.get(unitId);
  }

  /** The published tour of a listing guests can see. */
  async publicTour(unitId: string) {
    const r = await this.db.query(
      `SELECT ut.* FROM public.unit_tours ut
       JOIN public.rentable_units ru ON ru.unit_id = ut.unit_id
       JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
       WHERE ut.unit_id = $1 AND ut.published_at IS NOT NULL AND ru.archived_at IS NULL AND ${UNIT_VISIBLE}`,
      [unitId],
    );
    const tour = r.rows[0];
    if (!tour) throw new NotFoundException('This listing has no virtual tour');
    const scenes = await this.scenes(unitId);
    return { unit_id: unitId, start_scene_id: tour.start_scene_id ?? scenes[0]?.scene_id ?? null, published_at: tour.published_at, scenes };
  }

  private header(unit: any, tour: any) {
    return {
      unit_id: unit.unit_id,
      unit_name: unit.unit_name,
      property_name: unit.property_name,
      property_type: unit.property_type,
      city: unit.city,
      owner_name: unit.owner_name,
      published_at: tour?.published_at ?? null,
      start_scene_id: tour?.start_scene_id ?? null,
    };
  }

  private async scenes(unitId: string) {
    return (
      await this.db.query(
        `SELECT scene_id, media_id, name, position, start_yaw, links FROM public.tour_scenes WHERE unit_id = $1 ORDER BY position, created_at`,
        [unitId],
      )
    ).rows;
  }

  private async scene(unitId: string, sceneId: string) {
    const s = (await this.db.query(`SELECT * FROM public.tour_scenes WHERE unit_id = $1 AND scene_id = $2`, [unitId, sceneId])).rows[0];
    if (!s) throw new NotFoundException('Room not found');
    return s;
  }

  private async unit(unitId: string) {
    const r = await this.db.query(
      `SELECT ru.unit_id, ru.name AS unit_name, p.name AS property_name, p.property_type, p.city, o.name AS owner_name, o.email AS owner_email
       FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id JOIN public.users o ON o.user_id = ba.user_id
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL`,
      [unitId],
    );
    if (!r.rows[0]) throw new NotFoundException('Listing not found');
    return r.rows[0];
  }
}
