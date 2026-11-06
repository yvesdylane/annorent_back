import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePropertyVisitDto } from './dto/createPropertyVisitDto.js';
import { PaginationDto, PaginatedResult } from '../common/dto/pagination.dto.js';

@Injectable()
export class PropertyVisitsService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreatePropertyVisitDto) {
    const scheduled = new Date(dto.scheduledTime);
    if (isNaN(scheduled.getTime())) throw new BadRequestException('Invalid scheduledTime');
    if (scheduled <= new Date()) throw new BadRequestException('scheduledTime must be in the future');

    const property = await this.db.query(
      `SELECT property_id FROM public.properties WHERE property_id = $1 AND archived_at IS NULL`,
      [dto.propertyId],
    );
    if (!property.rows[0]) throw new NotFoundException('Property not found');

    if (dto.unitId) {
      const unit = await this.db.query(
        `SELECT unit_id FROM public.rentable_units WHERE unit_id = $1 AND property_id = $2 AND archived_at IS NULL`,
        [dto.unitId, dto.propertyId],
      );
      if (!unit.rows[0]) throw new NotFoundException('Unit not found for this property');
    }

    const result = await this.db.query(
      `INSERT INTO public.property_visits (user_id, property_id, unit_id, scheduled_time, status)
       VALUES ($1, $2, $3, $4, 'requested')
       RETURNING *`,
      [userId, dto.propertyId, dto.unitId || null, scheduled.toISOString()],
    );
    return result.rows[0];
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
      dataQuery = `SELECT * FROM public.property_visits ORDER BY scheduled_time DESC LIMIT $1 OFFSET $2`;
      params.push(limit, offset);
    } else if (role === 'owner') {
      countQuery = `SELECT COUNT(*)::int AS total FROM public.property_visits pv
        JOIN public.properties p ON p.property_id = pv.property_id
        JOIN public.business_accounts ba ON ba.account_id = p.account_id
        WHERE ba.user_id = $1`;
      dataQuery = `SELECT pv.* FROM public.property_visits pv
        JOIN public.properties p ON p.property_id = pv.property_id
        JOIN public.business_accounts ba ON ba.account_id = p.account_id
        WHERE ba.user_id = $1
        ORDER BY pv.scheduled_time DESC LIMIT $2 OFFSET $3`;
      params.push(userId, limit, offset);
    } else {
      countQuery = `SELECT COUNT(*)::int AS total FROM public.property_visits WHERE user_id = $1`;
      dataQuery = `SELECT * FROM public.property_visits WHERE user_id = $1 ORDER BY scheduled_time DESC LIMIT $2 OFFSET $3`;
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

  async findOne(userId: string, role: string, visitId: string) {
    const result = await this.db.query(`SELECT * FROM public.property_visits WHERE visit_id = $1`, [visitId]);
    if (!result.rows[0]) throw new NotFoundException('Visit not found');
    const visit = result.rows[0];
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
    if (visit.status !== 'requested') throw new BadRequestException('Only requested visits can be confirmed');
    const result = await this.db.query(
      `UPDATE public.property_visits SET status = 'confirmed', updated_at = now() WHERE visit_id = $1 RETURNING *`,
      [visitId],
    );
    return result.rows[0];
  }

  async complete(userId: string, role: string, visitId: string) {
    const visit = await this.assertOwnerOrAdmin(userId, role, visitId);
    if (visit.status !== 'confirmed') throw new BadRequestException('Only confirmed visits can be completed');
    const result = await this.db.query(
      `UPDATE public.property_visits SET status = 'completed', updated_at = now() WHERE visit_id = $1 RETURNING *`,
      [visitId],
    );
    return result.rows[0];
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
    const result = await this.db.query(
      `UPDATE public.property_visits SET status = 'cancelled', updated_at = now() WHERE visit_id = $1 RETURNING *`,
      [visitId],
    );
    return result.rows[0];
  }
}
