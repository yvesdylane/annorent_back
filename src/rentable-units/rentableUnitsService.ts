import { IS_RENTED, NOT_RENTED } from '../common/rented.js';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreateRentableUnitDto } from './dto/createRentableUnitDto.js';
import { UpdateRentableUnitDto } from './dto/updateRentableUnitDto.js';
import { PaginationDto, PaginatedResult } from '../common/dto/pagination.dto.js';
import { getPaginationParams, paginate } from '../common/pagination.helper.js';
import { BA_JOIN, UNIT_VISIBLE } from '../common/visibility.js';
import { HAS_TOUR } from '../common/tour.js';

const UNIT_COLUMNS = `ru.*, p.name AS property_name, p.property_type, p.city, p.town, p.area,
  (SELECT m.media_id FROM public.media m
     WHERE m.type = 'photo' AND m.status = 'ready'
       AND (m.unit_id = ru.unit_id OR m.property_id = ru.property_id)
     ORDER BY (m.unit_id IS NULL), m.position ASC, m.created_at ASC LIMIT 1) AS cover_media_id,
  ${HAS_TOUR} AS has_tour`;

/**
 * Public lists hide units the owner paused (status 'maintenance'), and anything
 * not yet visible: unverified owner or not approved by an admin (issue #55).
 */
const PUBLICLY_LISTED = `ru.status = 'available' AND ${UNIT_VISIBLE} AND ${NOT_RENTED}`;
const PUBLIC_FROM = `public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}`;

/** Changing these sends a home back to review; status, furnished and dates don't. */
const REVIEWED_FIELDS = ['name', 'unitType', 'pricingModel', 'priceAmount', 'capacity', 'bedrooms', 'bathrooms', 'areaSqm', 'description', 'beds'];

@Injectable()
export class RentableUnitsService {
  constructor(private readonly db: DatabaseService) {}

  private async getPropertyWithOwnership(propertyId: string, userId: string) {
    const result = await this.db.query(
      `SELECT p.property_id, p.property_type, p.account_id, ba.user_id
       FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE p.property_id = $1 AND p.archived_at IS NULL`,
      [propertyId],
    );
    if (!result.rows[0]) throw new NotFoundException('Property not found');
    if (result.rows[0].user_id !== userId) throw new ForbiddenException('You do not own this property');
    // Owners can list before verification: listings stay hidden until it's done (issue #55).
    return result.rows[0];
  }

  private validateUnitTypeForProperty(unitType: string, propertyType: string) {
    if (propertyType === 'hotel') {
      if (unitType !== 'hotel_room' && unitType !== 'room') {
        throw new BadRequestException('Hotels should use hotel_room or room unit types');
      }
    }
    if (propertyType === 'building') {
      if (unitType === 'hotel_room') {
        throw new BadRequestException('hotel_room can only be used for hotels');
      }
    }
  }

  async create(userId: string, dto: CreateRentableUnitDto) {
    const property = await this.getPropertyWithOwnership(dto.propertyId, userId);
    this.validateUnitTypeForProperty(dto.unitType, property.property_type);
    if (dto.priceAmount < 0) throw new BadRequestException('priceAmount must be >= 0');
    if (dto.capacity < 1) throw new BadRequestException('capacity must be > 0');

    const result = await this.db.query(
      `INSERT INTO public.rentable_units (property_id, name, unit_type, pricing_model, price_amount, capacity, bedrooms, bathrooms, area_sqm, status, description, beds, furnished, available_from, review_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *`,
      [
        dto.propertyId,
        dto.name,
        dto.unitType,
        dto.pricingModel,
        dto.priceAmount,
        dto.capacity,
        dto.bedrooms || null,
        dto.bathrooms || null,
        dto.areaSqm || null,
        dto.status || 'available',
        dto.description?.trim() || null,
        dto.beds?.trim() || null,
        dto.furnished ?? false,
        dto.availableFrom || null,
        // A hotel room is reviewed with its hotel; a home waits for its own review.
        property.property_type === 'hotel' ? 'approved' : 'pending_review',
      ],
    );
    return result.rows[0];
  }

  async listByProperty(
    propertyId: string,
    pagination?: PaginationDto,
    filters?: { unitType?: string; pricingModel?: string; minPrice?: number; maxPrice?: number; city?: string },
  ): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(pagination?.page, pagination?.limit);
    const prop = await this.db.query(`SELECT property_id FROM public.properties WHERE property_id = $1 AND archived_at IS NULL`, [propertyId]);
    if (!prop.rows[0]) throw new NotFoundException('Property not found');

    const conditions: string[] = ['ru.property_id = $1', 'ru.archived_at IS NULL', PUBLICLY_LISTED];
    const params: any[] = [propertyId];
    let idx = 2;
    if (filters?.unitType) {
      conditions.push(`ru.unit_type = $${idx++}`);
      params.push(filters.unitType);
    }
    if (filters?.pricingModel) {
      conditions.push(`ru.pricing_model = $${idx++}`);
      params.push(filters.pricingModel);
    }
    if (filters?.minPrice !== undefined && filters?.minPrice !== null) {
      conditions.push(`ru.price_amount >= $${idx++}`);
      params.push(filters.minPrice);
    }
    if (filters?.maxPrice !== undefined && filters?.maxPrice !== null) {
      conditions.push(`ru.price_amount <= $${idx++}`);
      params.push(filters.maxPrice);
    }

    const count = await this.db.query(`SELECT COUNT(*)::int as total FROM ${PUBLIC_FROM} WHERE ${conditions.join(' AND ')}`, params);
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT ${UNIT_COLUMNS} FROM ${PUBLIC_FROM} WHERE ${conditions.join(' AND ')} ORDER BY ru.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  async listAll(
    pagination?: PaginationDto,
    filters?: { unitType?: string; pricingModel?: string; minPrice?: number; maxPrice?: number; city?: string },
  ): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(pagination?.page, pagination?.limit);
    const conditions: string[] = ['ru.archived_at IS NULL', 'p.archived_at IS NULL', PUBLICLY_LISTED];
    const params: any[] = [];
    let idx = 1;
    if (filters?.unitType) {
      conditions.push(`ru.unit_type = $${idx++}`);
      params.push(filters.unitType);
    }
    if (filters?.pricingModel) {
      conditions.push(`ru.pricing_model = $${idx++}`);
      params.push(filters.pricingModel);
    }
    if (filters?.minPrice !== undefined && filters?.minPrice !== null) {
      conditions.push(`ru.price_amount >= $${idx++}`);
      params.push(filters.minPrice);
    }
    if (filters?.maxPrice !== undefined && filters?.maxPrice !== null) {
      conditions.push(`ru.price_amount <= $${idx++}`);
      params.push(filters.maxPrice);
    }
    if (filters?.city) {
      conditions.push(`lower(p.city) = lower($${idx++})`);
      params.push(filters.city);
    }

    const count = await this.db.query(`SELECT COUNT(*)::int as total FROM ${PUBLIC_FROM} WHERE ${conditions.join(' AND ')}`, params);
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT ${UNIT_COLUMNS} FROM ${PUBLIC_FROM} WHERE ${conditions.join(' AND ')} ORDER BY ru.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  /** The owner's own units: with the review state and whether the account is verified. */
  async listMine(userId: string, pagination?: PaginationDto): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(pagination?.page, pagination?.limit);
    const count = await this.db.query(
      `SELECT COUNT(*)::int as total FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ba.user_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL`,
      [userId],
    );
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT ${UNIT_COLUMNS}, p.review_status AS property_review_status, p.review_note AS property_review_note,
         ba.verification_status AS owner_verification, ${UNIT_VISIBLE} AS visible, ${IS_RENTED} AS rented
       FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ba.user_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL
       ORDER BY ru.created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  async getById(unitId: string) {
    const result = await this.db.query(
      `SELECT ${UNIT_COLUMNS}, ba.user_id as owner_id FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL`,
      [unitId],
    );
    if (!result.rows[0]) throw new NotFoundException('Rentable unit not found');
    return result.rows[0];
  }

  /** Public view of a unit: only if visible to others, without owner identifiers or review notes. */
  async getPublicById(unitId: string) {
    const result = await this.db.query(
      `SELECT ${UNIT_COLUMNS} FROM ${PUBLIC_FROM}
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL AND ${UNIT_VISIBLE}`,
      [unitId],
    );
    if (!result.rows[0]) throw new NotFoundException('Rentable unit not found');
    const { review_note: _note, reviewed_by: _by, ...unit } = result.rows[0];
    return unit;
  }

  async update(userId: string, unitId: string, dto: UpdateRentableUnitDto) {
    const unit = await this.getById(unitId);
    if (unit.owner_id !== userId) throw new ForbiddenException('You do not own this unit');

    if (dto.unitType) {
      this.validateUnitTypeForProperty(dto.unitType, unit.property_type);
    }
    if (dto.priceAmount !== undefined && dto.priceAmount < 0) throw new BadRequestException('priceAmount must be >= 0');
    if (dto.capacity !== undefined && dto.capacity < 1) throw new BadRequestException('capacity must be > 0');

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;
    const map: any = {
      name: 'name',
      unitType: 'unit_type',
      pricingModel: 'pricing_model',
      priceAmount: 'price_amount',
      capacity: 'capacity',
      bedrooms: 'bedrooms',
      bathrooms: 'bathrooms',
      areaSqm: 'area_sqm',
      status: 'status',
      description: 'description',
      beds: 'beds',
      furnished: 'furnished',
      availableFrom: 'available_from',
    };
    for (const [k, v] of Object.entries(dto)) {
      if (v !== undefined && map[k]) {
        fields.push(`${map[k]} = $${idx++}`);
        values.push(v);
      }
    }
    if (fields.length === 0) return unit;
    // Content changes on a home go back to review (hotel rooms follow their hotel).
    const contentChanged = REVIEWED_FIELDS.some((k) => (dto as Record<string, unknown>)[k] !== undefined);
    if (contentChanged && unit.property_type !== 'hotel' && unit.review_status !== 'pending_review') {
      fields.push(`review_status = 'pending_review'`, `review_note = NULL`, `submitted_at = now()`);
    }
    values.push(unitId);
    const result = await this.db.query(
      `UPDATE public.rentable_units SET ${fields.join(', ')}, updated_at = now() WHERE unit_id = $${idx} AND archived_at IS NULL RETURNING *`,
      values,
    );
    return result.rows[0];
  }

  async remove(userId: string, unitId: string) {
    const unit = await this.getById(unitId);
    if (unit.owner_id !== userId) throw new ForbiddenException('You do not own this unit');
    await this.db.query(`UPDATE public.rentable_units SET archived_at = now() WHERE unit_id = $1`, [unitId]);
    return { message: 'Rentable unit archived' };
  }
}
