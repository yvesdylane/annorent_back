import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreateAgreementDto } from './dto/createAgreementDto.js';

@Injectable()
export class AgreementsService {
  constructor(private readonly db: DatabaseService) {}

  private async getUnitWithOwnership(unitId: string, userId: string) {
    const result = await this.db.query(
      `SELECT ru.unit_id, ru.property_id, ba.user_id, ba.verification_status
       FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL`,
      [unitId],
    );
    if (!result.rows[0]) throw new NotFoundException('Unit not found');
    if (result.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this unit');
    if (result.rows[0].verification_status !== 'verified') throw new ForbiddenException('Business account must be verified');
    return result.rows[0];
  }

  async create(userId: string, role: string, dto: CreateAgreementDto) {
    if (role !== 'owner' && role !== 'admin') throw new ForbiddenException('Only owners can propose agreements');

    await this.getUnitWithOwnership(dto.unitId, userId);

    let tenantId = dto.tenantId;
    if (dto.bookingId) {
      const booking = await this.db.query(`SELECT booking_id, user_id, unit_id, status FROM public.bookings WHERE booking_id = $1`, [dto.bookingId]);
      if (!booking.rows[0]) throw new NotFoundException('Booking not found');
      if (booking.rows[0].unit_id !== dto.unitId) throw new BadRequestException('Booking does not match unit');
      if (booking.rows[0].status === 'cancelled') throw new BadRequestException('Cannot create agreement from cancelled booking');
      tenantId = tenantId || booking.rows[0].user_id;
    }

    if (!tenantId) throw new BadRequestException('tenantId or bookingId is required');

    const start = new Date(dto.startDate);
    const end = dto.endDate ? new Date(dto.endDate) : null;
    if (isNaN(start.getTime())) throw new BadRequestException('Invalid startDate');
    if (end && isNaN(end.getTime())) throw new BadRequestException('Invalid endDate');
    if (end && end <= start) throw new BadRequestException('endDate must be after startDate');

    const result = await this.db.query(
      `INSERT INTO public.agreements (unit_id, tenant_id, booking_id, agreed_amount, billing_interval, start_date, end_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed')
       RETURNING *`,
      [dto.unitId, tenantId, dto.bookingId || null, dto.agreedAmount, dto.billingInterval || null, dto.startDate, dto.endDate || null],
    );
    return result.rows[0];
  }

  async findAll(userId: string, role: string) {
    if (role === 'admin') {
      const result = await this.db.query(`SELECT * FROM public.agreements ORDER BY created_at DESC`);
      return result.rows;
    }
    if (role === 'owner') {
      const result = await this.db.query(
        `SELECT a.* FROM public.agreements a
         JOIN public.rentable_units ru ON ru.unit_id = a.unit_id
         JOIN public.properties p ON p.property_id = ru.property_id
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE ba.user_id = $1 AND p.archived_at IS NULL AND ru.archived_at IS NULL
         ORDER BY a.created_at DESC`,
        [userId],
      );
      return result.rows;
    }
    // tenant
    const result = await this.db.query(`SELECT * FROM public.agreements WHERE tenant_id = $1 ORDER BY created_at DESC`, [userId]);
    return result.rows;
  }

  async findOne(userId: string, role: string, agreementId: string) {
    const result = await this.db.query(`SELECT * FROM public.agreements WHERE agreement_id = $1`, [agreementId]);
    if (!result.rows[0]) throw new NotFoundException('Agreement not found');
    const agreement = result.rows[0];
    if (role === 'admin') return agreement;
    if (agreement.tenant_id === userId) return agreement;
    if (role === 'owner') {
      const ownerCheck = await this.db.query(
        `SELECT ba.user_id FROM public.rentable_units ru
         JOIN public.properties p ON p.property_id = ru.property_id
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE ru.unit_id = $1`,
        [agreement.unit_id],
      );
      if (ownerCheck.rows[0]?.user_id === userId) return agreement;
    }
    throw new ForbiddenException('Not allowed');
  }

  async accept(userId: string, role: string, agreementId: string) {
    const agreement = await this.findOne(userId, role, agreementId);
    if (agreement.tenant_id !== userId) throw new ForbiddenException('Only tenant can accept');
    if (agreement.status !== 'proposed') throw new BadRequestException('Agreement cannot be accepted');
    const result = await this.db.query(
      `UPDATE public.agreements SET status = 'active', accepted_at = now(), updated_at = now() WHERE agreement_id = $1 RETURNING *`,
      [agreementId],
    );
    return result.rows[0];
  }

  async cancel(userId: string, role: string, agreementId: string) {
    const agreement = await this.findOne(userId, role, agreementId);
    if (agreement.status === 'ended') throw new BadRequestException('Cannot cancel ended agreement');
    // tenant or owner can cancel
    if (agreement.tenant_id !== userId && role !== 'owner' && role !== 'admin') throw new ForbiddenException('Not allowed');
    const result = await this.db.query(
      `UPDATE public.agreements SET status = 'cancelled', updated_at = now() WHERE agreement_id = $1 RETURNING *`,
      [agreementId],
    );
    return result.rows[0];
  }
}
