import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';
import { BA_JOIN, PROPERTY_VISIBLE, UNIT_VISIBLE } from '../common/visibility.js';
import { CreateInquiryDto } from './dto/createInquiryDto.js';

/** An inquiry with its listing, the sender and the owner. */
const INQUIRY_COLUMNS = `i.*, p.name AS property_name, p.property_type, p.city, ru.name AS unit_name,
  sender.name AS sender_name, sender.email AS sender_email, COALESCE(NULLIF(i.contact_phone, ''), sender.phone_number) AS sender_phone,
  owner.user_id AS owner_id, COALESCE(ba.business_name, owner.name) AS owner_name`;
const INQUIRY_FROM = `public.inquiries i
  JOIN public.properties p ON p.property_id = i.property_id
  LEFT JOIN public.rentable_units ru ON ru.unit_id = i.unit_id
  JOIN public.users sender ON sender.user_id = i.user_id
  JOIN public.business_accounts ba ON ba.account_id = p.account_id
  JOIN public.users owner ON owner.user_id = ba.user_id`;

@Injectable()
export class InquiriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
  ) {}

  private async one(inquiryId: string) {
    const result = await this.db.query(`SELECT ${INQUIRY_COLUMNS} FROM ${INQUIRY_FROM} WHERE i.inquiry_id = $1`, [inquiryId]);
    if (!result.rows[0]) throw new NotFoundException('Inquiry not found');
    return result.rows[0];
  }

  private publicView(row: any, forOwner: boolean) {
    const { owner_id: _ownerId, ...rest } = row;
    if (forOwner) return rest;
    // The sender doesn't need their own contact details echoed back; keep the shape small.
    const { sender_email: _e, sender_phone: _p, ...mine } = rest;
    return mine;
  }

  async create(userId: string, dto: CreateInquiryDto) {
    let propertyId = dto.propertyId;
    let unitId: string | null = null;
    if (dto.unitId) {
      const unit = await this.db.query(
        `SELECT ru.unit_id, ru.property_id FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
         WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL AND ${UNIT_VISIBLE}`,
        [dto.unitId],
      );
      if (!unit.rows[0]) throw new NotFoundException('Listing not found');
      propertyId = unit.rows[0].property_id;
      unitId = unit.rows[0].unit_id;
    } else {
      const property = await this.db.query(
        `SELECT p.property_id FROM public.properties p ${BA_JOIN} WHERE p.property_id = $1 AND p.archived_at IS NULL AND ${PROPERTY_VISIBLE}`,
        [propertyId],
      );
      if (!property.rows[0]) throw new NotFoundException('Listing not found');
    }
    const owner = await this.db.query(
      `SELECT ba.user_id FROM public.properties p JOIN public.business_accounts ba ON ba.account_id = p.account_id WHERE p.property_id = $1`,
      [propertyId],
    );
    if (owner.rows[0]?.user_id === userId) throw new BadRequestException("You can't send an inquiry about your own listing");

    const result = await this.db.query(
      `INSERT INTO public.inquiries (user_id, property_id, unit_id, message, contact_phone) VALUES ($1, $2, $3, $4, $5) RETURNING inquiry_id`,
      [userId, propertyId, unitId, dto.message.trim(), dto.contactPhone?.trim() || null],
    );
    const inquiry = await this.one(result.rows[0].inquiry_id);
    void this.email.sendNotification(
      await this.emailFor(inquiry.owner_id),
      `New inquiry about ${this.listingTitle(inquiry)}`,
      `${inquiry.sender_name} wrote:\n\n${inquiry.message}\n\nReply from your Annorent inbox: ${this.appUrl('/owner/inquiries')}`,
    );
    return this.publicView(inquiry, false);
  }

  async findMine(userId: string) {
    const result = await this.db.query(`SELECT ${INQUIRY_COLUMNS} FROM ${INQUIRY_FROM} WHERE i.user_id = $1 ORDER BY i.created_at DESC`, [userId]);
    return result.rows.map((r: any) => this.publicView(r, false));
  }

  async findReceived(userId: string, role: string) {
    const result =
      role === 'admin'
        ? await this.db.query(`SELECT ${INQUIRY_COLUMNS} FROM ${INQUIRY_FROM} ORDER BY i.created_at DESC`)
        : await this.db.query(`SELECT ${INQUIRY_COLUMNS} FROM ${INQUIRY_FROM} WHERE ba.user_id = $1 ORDER BY i.created_at DESC`, [userId]);
    return result.rows.map((r: any) => this.publicView(r, true));
  }

  private async forOwner(userId: string, role: string, inquiryId: string) {
    const inquiry = await this.one(inquiryId);
    if (role !== 'admin' && inquiry.owner_id !== userId) throw new ForbiddenException('Not allowed');
    return inquiry;
  }

  async reply(userId: string, role: string, inquiryId: string, message: string) {
    const inquiry = await this.forOwner(userId, role, inquiryId);
    if (inquiry.status === 'closed') throw new BadRequestException('Reopen the inquiry before replying');
    await this.db.query(
      `UPDATE public.inquiries SET status = 'replied', reply = $2, replied_at = now(), updated_at = now() WHERE inquiry_id = $1`,
      [inquiryId, message.trim()],
    );
    const updated = await this.one(inquiryId);
    void this.email.sendNotification(
      await this.emailFor(updated.user_id),
      `${updated.owner_name} replied about ${this.listingTitle(updated)}`,
      `${updated.reply}\n\nSee your inquiries: ${this.appUrl('/account/inquiries')}`,
    );
    return this.publicView(updated, true);
  }

  async close(userId: string, role: string, inquiryId: string) {
    await this.forOwner(userId, role, inquiryId);
    await this.db.query(`UPDATE public.inquiries SET status = 'closed', closed_at = now(), updated_at = now() WHERE inquiry_id = $1`, [inquiryId]);
    return this.publicView(await this.one(inquiryId), true);
  }

  /** Back to "replied" if the owner already answered, else "new". */
  async reopen(userId: string, role: string, inquiryId: string) {
    await this.forOwner(userId, role, inquiryId);
    await this.db.query(
      `UPDATE public.inquiries SET status = CASE WHEN reply IS NULL THEN 'new'::inquiry_status ELSE 'replied'::inquiry_status END, closed_at = NULL, updated_at = now() WHERE inquiry_id = $1`,
      [inquiryId],
    );
    return this.publicView(await this.one(inquiryId), true);
  }

  /** The user's email, unless they turned off "New messages" emails. */
  private async emailFor(userId: string): Promise<string | undefined> {
    const result = await this.db.query(`SELECT email, notification_prefs->>'newMessages' AS new_messages FROM public.users WHERE user_id = $1`, [userId]);
    const row = result.rows[0];
    return row && row.new_messages !== 'false' ? row.email : undefined;
  }

  private listingTitle(row: any) {
    return row.unit_name && row.unit_name !== row.property_name ? `${row.unit_name} · ${row.property_name}` : row.property_name;
  }

  private appUrl(path: string) {
    const base = process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
    return `${base.replace(/\/+$/, '')}${path}`;
  }
}
