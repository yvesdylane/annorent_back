import { IS_RENTED } from '../common/rented.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePropertyVisitDto } from './dto/createPropertyVisitDto.js';
import { BA_JOIN, PROPERTY_VISIBLE, UNIT_VISIBLE } from '../common/visibility.js';
import { PaginationDto, PaginatedResult } from '../common/dto/pagination.dto.js';

/** A visit and who asked for it (the owner needs a name and a number to call). */
// The phone given for this visit wins over the account's (optional) phone.
const VISIT_COLUMNS = `pv.*, u.name AS visitor_name, COALESCE(NULLIF(pv.contact_phone, ''), u.phone_number) AS visitor_phone`;
const VISIT_FROM = `public.property_visits pv JOIN public.users u ON u.user_id = pv.user_id`;

@Injectable()
export class PropertyVisitsService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreatePropertyVisitDto) {
    const scheduled = new Date(dto.scheduledTime);
    if (isNaN(scheduled.getTime())) throw new BadRequestException('Invalid scheduledTime');
    if (scheduled <= new Date()) throw new BadRequestException('scheduledTime must be in the future');

    const property = await this.db.query(
      `SELECT p.property_id FROM public.properties p ${BA_JOIN} WHERE p.property_id = $1 AND p.archived_at IS NULL AND ${PROPERTY_VISIBLE}`,
      [dto.propertyId],
    );
    if (!property.rows[0]) throw new NotFoundException('Property not found');

    if (dto.unitId) {
      const unit = await this.db.query(
        `SELECT ru.unit_id, ${IS_RENTED} AS rented FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
         WHERE ru.unit_id = $1 AND ru.property_id = $2 AND ru.archived_at IS NULL AND ${UNIT_VISIBLE}`,
        [dto.unitId, dto.propertyId],
      );
      if (!unit.rows[0]) throw new NotFoundException('Unit not found for this property');
      if (unit.rows[0].rented) throw new ConflictException('This home is rented at the moment');
    }

    const result = await this.db.query(
      `INSERT INTO public.property_visits (user_id, property_id, unit_id, scheduled_time, status, note, contact_phone)
       VALUES ($1, $2, $3, $4, 'requested', $5, $6)
       RETURNING visit_id`,
      [userId, dto.propertyId, dto.unitId || null, scheduled.toISOString(), dto.note?.trim() || null, dto.contactPhone?.trim() || null],
    );
    return this.withVisitor(result.rows[0].visit_id);
  }

  async findAll(userId: string, role: string, pagination: PaginationDto): Promise<PaginatedResult<any>> {
    const page = pagination.page || 1;
    const limit = pagination.limit || 10;
    const offset = (page - 1) * limit;

    let countQuery = '';
    let dataQuery = '';
    const params: any[] = [];

    if (role === 'admin') {
      countQuery = `SELECT COUNT(*)::int AS total FROM public.property_visits`;
      dataQuery = `SELECT ${VISIT_COLUMNS} FROM ${VISIT_FROM} ORDER BY pv.scheduled_time DESC LIMIT $1 OFFSET $2`;
      params.push(limit, offset);
    } else if (role === 'owner') {
      countQuery = `SELECT COUNT(*)::int AS total FROM public.property_visits pv
        JOIN public.properties p ON p.property_id = pv.property_id
        JOIN public.business_accounts ba ON ba.account_id = p.account_id
        WHERE ba.user_id = $1`;
      dataQuery = `SELECT ${VISIT_COLUMNS} FROM ${VISIT_FROM}
        JOIN public.properties p ON p.property_id = pv.property_id
        JOIN public.business_accounts ba ON ba.account_id = p.account_id
        WHERE ba.user_id = $1
        ORDER BY pv.scheduled_time DESC LIMIT $2 OFFSET $3`;
      params.push(userId, limit, offset);
    } else {
      countQuery = `SELECT COUNT(*)::int AS total FROM public.property_visits WHERE user_id = $1`;
      dataQuery = `SELECT ${VISIT_COLUMNS} FROM ${VISIT_FROM} WHERE pv.user_id = $1 ORDER BY pv.scheduled_time DESC LIMIT $2 OFFSET $3`;
      params.push(userId, limit, offset);
    }

    const countResult = await this.db.query(countQuery, role === 'admin' ? [] : [userId]);
    const totalItems = countResult.rows[0]?.total || 0;
    const itemsResult = await this.db.query(dataQuery, params);

    return {
      items: itemsResult.rows,
      currentPage: page,
      totalPages: Math.ceil(totalItems / limit) || 1,
      totalItems,
    };
  }

  private async withVisitor(visitId: string) {
    const result = await this.db.query(`SELECT ${VISIT_COLUMNS} FROM ${VISIT_FROM} WHERE pv.visit_id = $1`, [visitId]);
    return result.rows[0];
  }

  private async setStatus(visitId: string, status: string, scheduledTime?: string) {
    await this.db.query(
      `UPDATE public.property_visits SET status = $2, scheduled_time = COALESCE($3, scheduled_time), updated_at = now() WHERE visit_id = $1`,
      [visitId, status, scheduledTime ?? null],
    );
    return this.withVisitor(visitId);
  }

  async findOne(userId: string, role: string, visitId: string) {
    const visit = await this.withVisitor(visitId);
    if (!visit) throw new NotFoundException('Visit not found');
    if (role === 'admin') return visit;
    if (visit.user_id === userId) return visit;
    if (role === 'owner') {
      const owner = await this.db.query(
        `SELECT ba.user_id FROM public.properties p
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_id = $1`,
        [visit.property_id],
      );
      if (owner.rows[0]?.user_id === userId) return visit;
    }
    throw new ForbiddenException('Not allowed');
  }

  private async assertOwnerOrAdmin(userId: string, role: string, visitId: string) {
    const visit = await this.findOne(userId, role, visitId);
    if (role === 'admin') return visit;
    if (role === 'owner') {
      const owner = await this.db.query(
        `SELECT ba.user_id FROM public.properties p
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_id = $1`,
        [visit.property_id],
      );
      if (owner.rows[0]?.user_id === userId) return visit;
    }
    throw new ForbiddenException('Only property owner or admin can perform this action');
  }

  async confirm(userId: string, role: string, visitId: string) {
    const visit = await this.assertOwnerOrAdmin(userId, role, visitId);
    if (visit.status !== 'requested' && visit.status !== 'rescheduled') {
      throw new BadRequestException('Only requested or rescheduled visits can be confirmed');
    }
    return this.setStatus(visitId, 'confirmed');
  }

  async complete(userId: string, role: string, visitId: string) {
    const visit = await this.assertOwnerOrAdmin(userId, role, visitId);
    if (visit.status !== 'confirmed') throw new BadRequestException('Only confirmed visits can be completed');
    return this.setStatus(visitId, 'completed');
  }

  /** The owner (or an admin) suggests another time; the visit is then "rescheduled" until confirmed or cancelled. */
  async reschedule(userId: string, role: string, visitId: string, scheduledTime: string) {
    const visit = await this.assertOwnerOrAdmin(userId, role, visitId);
    if (!['requested', 'confirmed', 'rescheduled'].includes(visit.status)) {
      throw new BadRequestException('Only requested, confirmed or rescheduled visits can be moved');
    }
    const scheduled = new Date(scheduledTime);
    if (isNaN(scheduled.getTime())) throw new BadRequestException('Invalid scheduledTime');
    if (scheduled <= new Date()) throw new BadRequestException('scheduledTime must be in the future');
    return this.setStatus(visitId, 'rescheduled', scheduled.toISOString());
  }

  async cancel(userId: string, role: string, visitId: string) {
    const visit = await this.findOne(userId, role, visitId);
    if (visit.status === 'completed' || visit.status === 'cancelled') {
      throw new BadRequestException('Cannot cancel this visit');
    }
    // requester or owner/admin can cancel
    if (visit.user_id !== userId && role !== 'owner' && role !== 'admin') {
      throw new ForbiddenException('Not allowed');
    }
    if (role === 'owner') {
      const owner = await this.db.query(
        `SELECT ba.user_id FROM public.properties p
         JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE p.property_id = $1`,
        [visit.property_id],
      );
      if (owner.rows[0]?.user_id !== userId) throw new ForbiddenException('Not allowed');
    }
    return this.setStatus(visitId, 'cancelled');
  }
}
