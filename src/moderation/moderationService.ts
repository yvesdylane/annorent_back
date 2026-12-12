import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { OWNER_VERIFIED } from '../common/visibility.js';

export type ModerationKind = 'property' | 'stay';
export type ReviewStatus = 'pending_review' | 'approved' | 'changes_requested' | 'rejected';
const STATUSES: ReviewStatus[] = ['pending_review', 'approved', 'changes_requested', 'rejected'];

/**
 * Listing moderation (issue #55). "property" = a home (a unit in a building),
 * reviewed on its own; "stay" = a hotel, reviewed as a whole with its rooms.
 */
@Injectable()
export class ModerationService {
  constructor(private readonly db: DatabaseService) {}

  static kindOf(kind: string): ModerationKind {
    if (kind !== 'property' && kind !== 'stay') throw new BadRequestException('kind must be property or stay');
    return kind;
  }

  async list(status?: string) {
    const filter = status && status !== 'all' ? status : 'pending_review';
    if (status !== 'all' && !STATUSES.includes(filter as ReviewStatus)) throw new BadRequestException('Unknown status');
    const where = status === 'all' ? 'true' : `review_status = '${filter}'`;
    const result = await this.db.query(
      `SELECT * FROM (
         SELECT 'property' AS kind, ru.unit_id AS id,
           CASE WHEN ru.name = p.name THEN ru.name ELSE ru.name || ' · ' || p.name END AS title,
           p.city, ba.business_name AS submitted_by, ba.user_id AS owner_id, ru.submitted_at, ru.review_status, ru.review_note,
           (${OWNER_VERIFIED}) AS owner_verified,
           (SELECT m.media_id FROM public.media m WHERE m.type = 'photo' AND m.status = 'ready' AND (m.unit_id = ru.unit_id OR m.property_id = ru.property_id)
              ORDER BY (m.unit_id IS NULL), m.position, m.created_at LIMIT 1) AS cover_media_id,
           NULL::int AS room_count
         FROM public.rentable_units ru
         JOIN public.properties p ON p.property_id = ru.property_id
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_type <> 'hotel' AND ru.archived_at IS NULL AND p.archived_at IS NULL
         UNION ALL
         SELECT 'stay', p.property_id, p.name, p.city, ba.business_name, ba.user_id, p.submitted_at, p.review_status, p.review_note,
           (${OWNER_VERIFIED}),
           (SELECT m.media_id FROM public.media m WHERE m.type = 'photo' AND m.status = 'ready' AND m.property_id = p.property_id
              ORDER BY m.position, m.created_at LIMIT 1),
           (SELECT COUNT(*)::int FROM public.rentable_units ru WHERE ru.property_id = p.property_id AND ru.archived_at IS NULL)
         FROM public.properties p
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_type = 'hotel' AND p.archived_at IS NULL
       ) items
       WHERE ${where}
       ORDER BY submitted_at ASC`,
    );
    return result.rows.map((row: any) => {
      const flags: string[] = [];
      if (!row.cover_media_id) flags.push('No photos');
      if (!row.owner_verified) flags.push('Owner not verified yet');
      if (row.kind === 'stay' && !row.room_count) flags.push('No rooms yet');
      const { owner_id: _o, room_count: _r, ...item } = row;
      return { ...item, flags };
    });
  }

  private async decide(kind: ModerationKind, id: string, reviewerId: string, status: ReviewStatus, note: string | null) {
    const table = kind === 'property' ? 'rentable_units' : 'properties';
    const key = kind === 'property' ? 'unit_id' : 'property_id';
    const typeCheck =
      kind === 'property'
        ? `AND property_id IN (SELECT property_id FROM public.properties WHERE property_type <> 'hotel')`
        : `AND property_type = 'hotel'`;
    const result = await this.db.query(
      `UPDATE public.${table} SET review_status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
       WHERE ${key} = $1 AND archived_at IS NULL ${typeCheck}
       RETURNING ${key} AS id, review_status, review_note, reviewed_at`,
      [id, status, note, reviewerId],
    );
    if (!result.rows[0]) throw new NotFoundException('Listing not found');
    return { kind, ...result.rows[0] };
  }

  approve(kind: ModerationKind, id: string, reviewerId: string) {
    return this.decide(kind, id, reviewerId, 'approved', null);
  }

  requestChanges(kind: ModerationKind, id: string, reviewerId: string, note: string) {
    return this.decide(kind, id, reviewerId, 'changes_requested', note.trim());
  }

  reject(kind: ModerationKind, id: string, reviewerId: string, note: string) {
    return this.decide(kind, id, reviewerId, 'rejected', note.trim());
  }
}
