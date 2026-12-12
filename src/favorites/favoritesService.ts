import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BA_JOIN, PROPERTY_VISIBLE, UNIT_VISIBLE } from '../common/visibility.js';
import { DatabaseService } from '../db/databaseService.js';

export type FavoriteKind = 'property' | 'stay';

@Injectable()
export class FavoritesService {
  constructor(private readonly db: DatabaseService) {}

  static kindOf(kind: string): FavoriteKind {
    if (kind !== 'property' && kind !== 'stay') throw new BadRequestException('kind must be property or stay');
    return kind;
  }

  /** Saved listings that still exist, newest first. */
  async list(userId: string) {
    const result = await this.db.query(
      `SELECT f.kind, f.target_id AS id, f.created_at FROM public.favorites f
       WHERE f.user_id = $1 AND (
         (f.kind = 'property' AND EXISTS (SELECT 1 FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
            WHERE ru.unit_id = f.target_id AND ru.archived_at IS NULL AND p.archived_at IS NULL AND ${UNIT_VISIBLE}))
         OR (f.kind = 'stay' AND EXISTS (SELECT 1 FROM public.properties p ${BA_JOIN} WHERE p.property_id = f.target_id AND p.property_type = 'hotel' AND p.archived_at IS NULL AND ${PROPERTY_VISIBLE}))
       )
       ORDER BY f.created_at DESC`,
      [userId],
    );
    return result.rows;
  }

  async add(userId: string, kind: FavoriteKind, id: string) {
    const exists =
      kind === 'property'
        ? await this.db.query(
            `SELECT 1 FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN} WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL AND ${UNIT_VISIBLE}`,
            [id],
          )
        : await this.db.query(`SELECT 1 FROM public.properties p ${BA_JOIN} WHERE p.property_id = $1 AND p.property_type = 'hotel' AND p.archived_at IS NULL AND ${PROPERTY_VISIBLE}`, [id]);
    if (!exists.rows[0]) throw new NotFoundException('Listing not found');
    const result = await this.db.query(
      `INSERT INTO public.favorites (user_id, kind, target_id) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, kind, target_id) DO UPDATE SET created_at = public.favorites.created_at
       RETURNING kind, target_id AS id, created_at`,
      [userId, kind, id],
    );
    return result.rows[0];
  }

  async remove(userId: string, kind: FavoriteKind, id: string) {
    await this.db.query(`DELETE FROM public.favorites WHERE user_id = $1 AND kind = $2 AND target_id = $3`, [userId, kind, id]);
    return { kind, id, removed: true };
  }
}
