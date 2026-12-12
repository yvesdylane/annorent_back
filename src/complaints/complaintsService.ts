import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';

export const COMPLAINT_CATEGORIES = ['listing_accuracy', 'payment_dispute', 'conduct', 'safety', 'other'] as const;
export const COMPLAINT_STATUSES = ['open', 'investigating', 'resolved'] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export interface NewComplaint {
  listingKind?: 'property' | 'stay';
  listingId?: string;
  userId?: string;
  bookingId?: string;
  visitId?: string;
  category: ComplaintCategory;
  message: string;
}

/** Everything a list row needs: who reported what, about whom, and in which context. */
const SELECT = `
  SELECT c.complaint_id, c.target_kind, c.category, c.message, c.status, c.resolution_note, c.resolved_at, c.created_at, c.updated_at,
         c.unit_id, c.property_id, c.booking_id, c.visit_id,
         r.user_id AS reporter_id, r.name AS reporter_name, r.email AS reporter_email,
         a.user_id AS against_id, a.name AS against_name, a.email AS against_email,
         CASE WHEN c.unit_id IS NOT NULL THEN ru.name || ' · ' || up.name ELSE hp.name END AS listing_title
  FROM public.complaints c
  JOIN public.users r ON r.user_id = c.reporter_id
  JOIN public.users a ON a.user_id = c.against_user_id
  LEFT JOIN public.rentable_units ru ON ru.unit_id = c.unit_id
  LEFT JOIN public.properties up ON up.property_id = ru.property_id
  LEFT JOIN public.properties hp ON hp.property_id = c.property_id`;

/** Reports about listings and users (issue #59). */
@Injectable()
export class ComplaintsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
  ) {}

  async create(reporterId: string, dto: NewComplaint) {
    const aboutUser = !!dto.userId || !!dto.bookingId || !!dto.visitId;
    if (!!dto.listingId === aboutUser) throw new BadRequestException('Report either a listing or a user');
    const target = dto.listingId ? await this.listingTarget(reporterId, dto) : await this.userTarget(reporterId, dto);
    if (target.againstUserId === reporterId) throw new BadRequestException("You can't report yourself or your own listing");

    const duplicate = await this.db.query(
      `SELECT 1 FROM public.complaints
       WHERE reporter_id = $1 AND status <> 'resolved' AND against_user_id = $2
         AND unit_id IS NOT DISTINCT FROM $3 AND property_id IS NOT DISTINCT FROM $4`,
      [reporterId, target.againstUserId, target.unitId, target.propertyId],
    );
    if (duplicate.rowCount) throw new ConflictException('You already reported this. An administrator is looking into it.');

    const inserted = await this.db.query(
      `INSERT INTO public.complaints (reporter_id, target_kind, unit_id, property_id, against_user_id, booking_id, visit_id, category, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING complaint_id`,
      [reporterId, dto.listingId ? 'listing' : 'user', target.unitId, target.propertyId, target.againstUserId, dto.bookingId ?? null, dto.visitId ?? null, dto.category, dto.message.trim()],
    );
    return this.one(inserted.rows[0].complaint_id);
  }

  async mine(reporterId: string) {
    return (await this.db.query(`${SELECT} WHERE c.reporter_id = $1 ORDER BY c.created_at DESC`, [reporterId])).rows;
  }

  async list(status?: string) {
    if (status && status !== 'all' && !COMPLAINT_STATUSES.includes(status as ComplaintStatus)) {
      throw new BadRequestException('status must be open, investigating, resolved or all');
    }
    const filter = status && status !== 'all' ? `WHERE c.status = $1` : '';
    return (await this.db.query(`${SELECT} ${filter} ORDER BY c.created_at DESC`, filter ? [status] : [])).rows;
  }

  async update(complaintId: string, adminId: string, status: ComplaintStatus, note?: string) {
    const current = await this.one(complaintId);
    const resolving = status === 'resolved' && current.status !== 'resolved';
    await this.db.query(
      `UPDATE public.complaints
       SET status = $2::complaint_status, resolution_note = COALESCE($3, resolution_note), handled_by = $4, updated_at = now(),
           resolved_at = CASE WHEN $2::text = 'resolved' THEN now() ELSE NULL END
       WHERE complaint_id = $1`,
      [complaintId, status, note?.trim() || null, adminId],
    );
    if (resolving) {
      const about = current.target_kind === 'listing' ? `the listing "${current.listing_title}"` : current.against_name;
      await this.email.sendNotification(
        current.reporter_email,
        'Your report on Annorent was reviewed',
        `Hello ${current.reporter_name},\n\nAn administrator reviewed your report about ${about} and closed it.${note?.trim() ? `\n\n${note.trim()}` : ''}\n\nThank you for helping keep Annorent safe.`,
      );
    }
    return this.one(complaintId);
  }

  private async one(complaintId: string) {
    const row = (await this.db.query(`${SELECT} WHERE c.complaint_id = $1`, [complaintId])).rows[0];
    if (!row) throw new NotFoundException('Report not found');
    return row;
  }

  /** A home is a unit in a building; a stay is a hotel. Any existing listing can be reported, except your own. */
  private async listingTarget(_reporterId: string, dto: NewComplaint) {
    if (dto.listingKind === 'stay') {
      const r = await this.db.query(
        `SELECT p.property_id, ba.user_id FROM public.properties p JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_id = $1 AND p.property_type = 'hotel'`,
        [dto.listingId],
      );
      if (!r.rows[0]) throw new NotFoundException('Listing not found');
      return { unitId: null, propertyId: r.rows[0].property_id as string, againstUserId: r.rows[0].user_id as string };
    }
    if (dto.listingKind !== 'property') throw new BadRequestException('listingKind must be property or stay');
    const r = await this.db.query(
      `SELECT ru.unit_id, ba.user_id FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ru.unit_id = $1 AND p.property_type <> 'hotel'`,
      [dto.listingId],
    );
    if (!r.rows[0]) throw new NotFoundException('Listing not found');
    return { unitId: r.rows[0].unit_id as string, propertyId: null, againstUserId: r.rows[0].user_id as string };
  }

  /**
   * A user can only be reported by the other party of a booking or viewing they
   * share. Without userId the report is about that other party (issue #61).
   */
  private async userTarget(reporterId: string, dto: NewComplaint) {
    if (!!dto.bookingId === !!dto.visitId) throw new BadRequestException('Report a user through one booking or viewing');
    const r = dto.bookingId
      ? await this.db.query(
          `SELECT b.user_id AS guest_id, ba.user_id AS owner_id FROM public.bookings b
           JOIN public.rentable_units ru ON ru.unit_id = b.unit_id
           JOIN public.properties p ON p.property_id = ru.property_id
           JOIN public.business_accounts ba ON ba.account_id = p.account_id
           WHERE b.booking_id = $1`,
          [dto.bookingId],
        )
      : await this.db.query(
          `SELECT v.user_id AS guest_id, ba.user_id AS owner_id FROM public.property_visits v
           JOIN public.properties p ON p.property_id = v.property_id
           JOIN public.business_accounts ba ON ba.account_id = p.account_id
           WHERE v.visit_id = $1`,
          [dto.visitId],
        );
    const link = r.rows[0];
    if (!link) throw new NotFoundException(dto.bookingId ? 'Booking not found' : 'Viewing not found');
    const parties = [link.guest_id, link.owner_id];
    if (!parties.includes(reporterId)) throw new ForbiddenException('You can only report the other person in your own booking or viewing');
    const other = reporterId === link.guest_id ? link.owner_id : link.guest_id;
    if (dto.userId && dto.userId !== other) throw new ForbiddenException('You can only report the other person in your own booking or viewing');
    return { unitId: null, propertyId: null, againstUserId: other as string };
  }
}
