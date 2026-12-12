import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';
import { CreateAgreementDto } from './dto/createAgreementDto.js';

/** Everything a list row needs, from either side. `$1` is the viewer. */
const SELECT = `
  SELECT a.*, CASE WHEN ba.user_id = $1 THEN 'owner' ELSE 'tenant' END AS my_side,
         ru.name AS unit_name, ru.pricing_model, p.property_id, p.name AS property_name, p.city, p.area,
         t.name AS tenant_name, t.email AS tenant_email, t.phone_number AS tenant_phone,
         o.name AS owner_name, o.email AS owner_email, COALESCE(ba.contact_phone, o.phone_number) AS owner_phone, ba.business_name,
         (SELECT m.media_id FROM public.media m WHERE m.unit_id = ru.unit_id AND m.type = 'photo' AND m.status = 'ready'
            ORDER BY m.position ASC, m.created_at ASC LIMIT 1) AS cover_media_id
  FROM public.agreements a
  JOIN public.rentable_units ru ON ru.unit_id = a.unit_id
  JOIN public.properties p ON p.property_id = ru.property_id
  JOIN public.business_accounts ba ON ba.account_id = p.account_id
  JOIN public.users t ON t.user_id = a.tenant_id
  JOIN public.users o ON o.user_id = ba.user_id`;

const money = (n: number | string) => `${Number(n).toLocaleString('en-US')} FCFA`;

/**
 * Rental agreements for homes (issue #67): the owner proposes, the tenant
 * accepts or declines; either side can end an active agreement.
 */
@Injectable()
export class AgreementsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
  ) {}

  async create(userId: string, _role: string, dto: CreateAgreementDto) {
    let unitId = dto.unitId;
    let tenantId = dto.tenantId;
    if (dto.visitId) {
      const visit = await this.db.query(`SELECT user_id, unit_id, property_id FROM public.property_visits WHERE visit_id = $1`, [dto.visitId]);
      if (!visit.rows[0]) throw new NotFoundException('Viewing not found');
      if (!visit.rows[0].unit_id) throw new BadRequestException('This viewing was for a building, not a home: choose the home');
      unitId = unitId ?? visit.rows[0].unit_id;
      if (unitId !== visit.rows[0].unit_id) throw new BadRequestException('Viewing does not match the home');
      tenantId = tenantId ?? visit.rows[0].user_id;
    }
    if (dto.bookingId) {
      const booking = await this.db.query(`SELECT user_id, unit_id, status FROM public.bookings WHERE booking_id = $1`, [dto.bookingId]);
      if (!booking.rows[0]) throw new NotFoundException('Booking not found');
      if (unitId && booking.rows[0].unit_id !== unitId) throw new BadRequestException('Booking does not match unit');
      if (booking.rows[0].status === 'cancelled') throw new BadRequestException('Cannot create agreement from cancelled booking');
      unitId = unitId ?? booking.rows[0].unit_id;
      tenantId = tenantId ?? booking.rows[0].user_id;
    }
    if (!unitId) throw new BadRequestException('unitId or visitId is required');
    if (!tenantId) throw new BadRequestException('tenantId, visitId or bookingId is required');

    const unit = await this.db.query(
      `SELECT ru.unit_id, ru.name, p.name AS property_name, p.property_type, ba.user_id, ba.verification_status
       FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL`,
      [unitId],
    );
    const home = unit.rows[0];
    if (!home) throw new NotFoundException('Unit not found');
    if (home.user_id !== userId) throw new ForbiddenException('You do not own this home');
    if (home.verification_status !== 'verified') throw new ForbiddenException('Your identity verification must be approved before you propose an agreement');
    if (home.property_type === 'hotel') throw new BadRequestException('Agreements are for homes; hotel rooms are booked');
    if (tenantId === userId) throw new BadRequestException("You can't rent your own home");
    const tenant = await this.db.query(`SELECT name, email FROM public.users WHERE user_id = $1`, [tenantId]);
    if (!tenant.rows[0]) throw new NotFoundException('Tenant not found');

    const start = new Date(dto.startDate);
    const end = dto.endDate ? new Date(dto.endDate) : null;
    if (isNaN(start.getTime())) throw new BadRequestException('Invalid startDate');
    if (end && isNaN(end.getTime())) throw new BadRequestException('Invalid endDate');
    if (end && end <= start) throw new BadRequestException('endDate must be after startDate');

    let inserted;
    try {
      inserted = await this.db.query(
        `INSERT INTO public.agreements (unit_id, tenant_id, booking_id, visit_id, agreed_amount, billing_interval, start_date, end_date, terms, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'proposed') RETURNING agreement_id`,
        [unitId, tenantId, dto.bookingId ?? null, dto.visitId ?? null, dto.agreedAmount, dto.billingInterval ?? 'monthly', dto.startDate, dto.endDate ?? null, dto.terms?.trim() || null],
      );
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('This home already has a proposed or active agreement');
      throw e;
    }
    const agreement = await this.one(inserted.rows[0].agreement_id, userId);
    await this.email.sendNotification(
      tenant.rows[0].email,
      'A rental agreement is waiting for you on Annorent',
      `Hello ${tenant.rows[0].name},\n\n${agreement.business_name ?? agreement.owner_name} proposes a rental agreement for ${home.name} · ${home.property_name}: ${money(dto.agreedAmount)} ${dto.billingInterval === 'yearly' ? 'per year' : dto.billingInterval === 'daily' ? 'per day' : 'per month'}, from ${dto.startDate}.\n\nOpen Annorent to read it and accept or decline.`,
    );
    return agreement;
  }

  /** Agreements where you're the tenant or the owner (an owner can also rent elsewhere). Admins see all. */
  async findAll(userId: string, role: string) {
    const where = role === 'admin' ? '' : 'WHERE a.tenant_id = $1 OR ba.user_id = $1';
    return (await this.db.query(`${SELECT} ${where} ORDER BY a.created_at DESC`, [userId])).rows;
  }

  async findOne(userId: string, role: string, agreementId: string) {
    const row = await this.one(agreementId, userId);
    if (role !== 'admin' && row.tenant_id !== userId && row.my_side !== 'owner') throw new ForbiddenException('Not allowed');
    return row;
  }

  async accept(userId: string, role: string, agreementId: string) {
    const a = await this.findOne(userId, role, agreementId);
    if (a.tenant_id !== userId) throw new ForbiddenException('Only the tenant can accept');
    if (a.status !== 'proposed') throw new BadRequestException('Agreement cannot be accepted');
    await this.db.query(`UPDATE public.agreements SET status = 'active', accepted_at = now(), updated_at = now() WHERE agreement_id = $1`, [agreementId]);
    await this.email.sendNotification(a.owner_email, 'Your rental agreement was accepted', `Hello ${a.owner_name},\n\n${a.tenant_name} accepted the rental agreement for ${a.unit_name} · ${a.property_name}. The home no longer appears in search while the agreement is active.`);
    return this.one(agreementId, userId);
  }

  async decline(userId: string, role: string, agreementId: string) {
    const a = await this.findOne(userId, role, agreementId);
    if (a.tenant_id !== userId) throw new ForbiddenException('Only the tenant can decline');
    if (a.status !== 'proposed') throw new BadRequestException('Agreement cannot be declined');
    await this.close(agreementId, 'cancelled', 'tenant');
    await this.email.sendNotification(a.owner_email, 'Your rental agreement was declined', `Hello ${a.owner_name},\n\n${a.tenant_name} declined the rental agreement for ${a.unit_name} · ${a.property_name}.`);
    return this.one(agreementId, userId);
  }

  /** The owner withdraws a proposal (admins can cancel any proposal). */
  async cancel(userId: string, role: string, agreementId: string) {
    const a = await this.findOne(userId, role, agreementId);
    if (a.status !== 'proposed') throw new BadRequestException('Only a proposed agreement can be withdrawn; end an active one instead');
    if (a.my_side !== 'owner' && role !== 'admin') throw new ForbiddenException('Only the owner can withdraw a proposal; decline it instead');
    await this.close(agreementId, 'cancelled', 'owner');
    await this.email.sendNotification(a.tenant_email, 'A rental agreement was withdrawn', `Hello ${a.tenant_name},\n\nThe owner withdrew the rental agreement for ${a.unit_name} · ${a.property_name}.`);
    return this.one(agreementId, userId);
  }

  /** Either side ends an active agreement; the home is available again. */
  async end(userId: string, role: string, agreementId: string) {
    const a = await this.findOne(userId, role, agreementId);
    if (a.status !== 'active') throw new BadRequestException('Only an active agreement can be ended');
    const side = a.tenant_id === userId ? 'tenant' : 'owner';
    await this.close(agreementId, 'ended', side);
    const [to, name] = side === 'tenant' ? [a.owner_email, a.owner_name] : [a.tenant_email, a.tenant_name];
    await this.email.sendNotification(to, 'A rental agreement has ended', `Hello ${name},\n\nThe rental agreement for ${a.unit_name} · ${a.property_name} was ended by the ${side}.`);
    return this.one(agreementId, userId);
  }

  private async close(agreementId: string, status: 'cancelled' | 'ended', by: 'owner' | 'tenant') {
    const [atCol, byCol] = status === 'ended' ? ['ended_at', 'ended_by'] : ['cancelled_at', 'cancelled_by'];
    await this.db.query(
      `UPDATE public.agreements SET status = $2::agreement_status, ${atCol} = now(), ${byCol} = $3, updated_at = now() WHERE agreement_id = $1`,
      [agreementId, status, by],
    );
  }

  private async one(agreementId: string, viewerId: string) {
    const row = (await this.db.query(`${SELECT} WHERE a.agreement_id = $2`, [viewerId, agreementId])).rows[0];
    if (!row) throw new NotFoundException('Agreement not found');
    return row;
  }
}
