import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { LocalStorageService } from '../storage/localStorageService.js';

// 10 MB per photo or short clip; larger uploads belong in a processing pipeline.
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

@Injectable()
export class MediaService {
  constructor(private readonly db: DatabaseService, private readonly storage: LocalStorageService) {}

  private async ensureOwnership(userId: string, propertyId?: string, unitId?: string) {
    if (propertyId && unitId) {
      throw new BadRequestException('Media must belong to either property or unit, not both');
    }
    if (!propertyId && !unitId) {
      throw new BadRequestException('Media must belong to either property or unit');
    }

    if (propertyId) {
      const result = await this.db.query(
        `SELECT p.property_id, ba.user_id, ba.verification_status
         FROM public.properties p
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_id = $1 AND p.archived_at IS NULL`,
        [propertyId],
      );
      if (!result.rows[0]) throw new NotFoundException('Property not found');
      if (result.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this property');
      if (result.rows[0].verification_status !== 'verified') throw new ForbiddenException('Business account must be verified');
      return;
    }

    if (unitId) {
      const result = await this.db.query(
        `SELECT ru.unit_id, ba.user_id, ba.verification_status
         FROM public.rentable_units ru
         JOIN public.properties p ON p.property_id = ru.property_id
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL`,
        [unitId],
      );
      if (!result.rows[0]) throw new NotFoundException('Rentable unit not found');
      if (result.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this unit');
      if (result.rows[0].verification_status !== 'verified') throw new ForbiddenException('Business account must be verified');
      return;
    }
  }

  private getMediaType(mimetype: string): 'photo' | 'video' | 'tour_3d' {
    if (mimetype.startsWith('image/')) return 'photo';
    if (mimetype.startsWith('video/')) return 'video';
    return 'photo';
  }

  async upload(userId: string, propertyId: string | undefined, unitId: string | undefined, type: string | undefined, position: number | undefined, file: Express.Multer.File) {
    await this.ensureOwnership(userId, propertyId, unitId);
    if (!file) throw new BadRequestException('File is required');

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
    if (!allowed.includes(file.mimetype)) {
      throw new BadRequestException('Invalid file type. Only images (JPG, PNG, WEBP) and videos (MP4, WEBM) are allowed');
    }

    const mediaType = (type as any) || this.getMediaType(file.mimetype);
    const subdir = propertyId ? `properties/${propertyId}` : `units/${unitId}`;
    const uploaded = await this.storage.uploadFile({ file, subdir, maxSizeBytes: MAX_MEDIA_BYTES, allowedMimeTypes: allowed });

    const result = await this.db.query(
      `INSERT INTO public.media (property_id, unit_id, type, storage_key, status, position)
       VALUES ($1, $2, $3, $4, 'ready', $5)
       RETURNING *`,
      [propertyId || null, unitId || null, mediaType, uploaded.relativePath, position || 0],
    );
    return result.rows[0];
  }

  async listByProperty(propertyId: string) {
    const result = await this.db.query(
      `SELECT * FROM public.media WHERE property_id = $1 ORDER BY position ASC, created_at ASC`,
      [propertyId],
    );
    return result.rows;
  }

  async listByUnit(unitId: string) {
    const result = await this.db.query(
      `SELECT * FROM public.media WHERE unit_id = $1 ORDER BY position ASC, created_at ASC`,
      [unitId],
    );
    return result.rows;
  }

  async remove(userId: string, mediaId: string) {
    const result = await this.db.query(`SELECT * FROM public.media WHERE media_id = $1`, [mediaId]);
    if (!result.rows[0]) throw new NotFoundException('Media not found');
    const media = result.rows[0];

    if (media.property_id) {
      const p = await this.db.query(
        `SELECT ba.user_id, ba.verification_status FROM public.properties p JOIN public.business_accounts ba ON ba.account_id = p.account_id WHERE p.property_id = $1`,
        [media.property_id],
      );
      if (!p.rows[0]) throw new NotFoundException('Property not found');
      if (p.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this media');
      if (p.rows[0].verification_status !== 'verified') throw new ForbiddenException('Business account must be verified');
    } else if (media.unit_id) {
      const u = await this.db.query(
        `SELECT ba.user_id, ba.verification_status FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id JOIN public.business_accounts ba ON ba.account_id = p.account_id WHERE ru.unit_id = $1`,
        [media.unit_id],
      );
      if (!u.rows[0]) throw new NotFoundException('Unit not found');
      if (u.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this media');
      if (u.rows[0].verification_status !== 'verified') throw new ForbiddenException('Business account must be verified');
    } else {
      throw new BadRequestException('Invalid media');
    }

    await this.db.query(`DELETE FROM public.media WHERE media_id = $1`, [mediaId]);
    return { message: 'Media deleted' };
  }

  getStorageService() {
    return this.storage;
  }
}
