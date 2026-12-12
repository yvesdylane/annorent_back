import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePropertyDto } from './dto/createPropertyDto.js';
import { UpdatePropertyDto } from './dto/updatePropertyDto.js';
import { ListPropertiesDto } from './dto/listPropertiesDto.js';
import { PaginationDto, PaginatedResult } from '../common/dto/pagination.dto.js';
import { getPaginationParams, paginate } from '../common/pagination.helper.js';
import { PROPERTY_VISIBLE } from '../common/visibility.js';

/**
 * Columns any visitor may see. `gps` and `street` are deliberately absent: the
 * exact location is only for the owner, an admin, or a tenant with an active
 * booking (models/Property.ts, database-model.md §6.5).
 *
 * `cover_media_id` is the first ready photo, `unit_count` and `min_price` /
 * `min_price_model` summarise the active units, so a listing card needs no
 * second request.
 */
const PUBLIC_COLUMNS = `
  p.property_id, p.account_id, p.property_type, p.name, p.description,
  p.country, p.city, p.town, p.area,
  p.ownership_verified, p.star_rating, p.rating_average, p.rating_count,
  p.has_parking, p.has_wifi, p.has_pool, p.near_road, p.has_security,
  p.has_elevator, p.has_generator, p.has_water, p.pet_friendly,
  p.check_in_from, p.check_out_by, p.house_rules,
  p.created_at, p.updated_at,
  ba.business_name,
  (SELECT m.media_id FROM public.media m
     WHERE m.property_id = p.property_id AND m.type = 'photo' AND m.status = 'ready'
     ORDER BY m.position ASC, m.created_at ASC LIMIT 1) AS cover_media_id,
  (SELECT COUNT(*)::int FROM public.rentable_units ru
     WHERE ru.property_id = p.property_id AND ru.archived_at IS NULL
       AND (p.property_type = 'hotel' OR ru.review_status = 'approved')) AS unit_count,
  cheapest.price_amount AS min_price,
  cheapest.pricing_model AS min_price_model`;

const CHEAPEST_UNIT_JOIN = `
  LEFT JOIN LATERAL (
    SELECT ru.price_amount, ru.pricing_model FROM public.rentable_units ru
    WHERE ru.property_id = p.property_id AND ru.archived_at IS NULL
      AND (p.property_type = 'hotel' OR ru.review_status = 'approved')
    ORDER BY ru.price_amount ASC LIMIT 1
  ) cheapest ON true`;

/** Owner-only extras: the precise address. */
const OWNER_COLUMNS = `${PUBLIC_COLUMNS},
  p.review_status, p.review_note, ba.verification_status AS owner_verification, ${PROPERTY_VISIBLE} AS visible,
  p.street,
  CASE WHEN p.gps IS NULL THEN NULL ELSE ST_Y(p.gps::geometry) END AS lat,
  CASE WHEN p.gps IS NULL THEN NULL ELSE ST_X(p.gps::geometry) END AS lng,
  p.archived_at`;

const AMENITY_COLUMNS: Record<string, string> = {
  hasParking: 'has_parking',
  hasWifi: 'has_wifi',
  hasPool: 'has_pool',
  nearRoad: 'near_road',
  hasSecurity: 'has_security',
  hasElevator: 'has_elevator',
  hasGenerator: 'has_generator',
  hasWater: 'has_water',
  petFriendly: 'pet_friendly',
};

@Injectable()
export class PropertyService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreatePropertyDto) {
    // Owners can list before verification (issue #55): the business account is
    // created, unverified, on the first listing; nothing is visible until it's verified.
    await this.db.query(
      `INSERT INTO public.business_accounts (user_id, business_name)
       SELECT user_id, name FROM public.users WHERE user_id = $1
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    const ba = await this.db.query(`SELECT account_id FROM public.business_accounts WHERE user_id = $1`, [userId]);
    if (!ba.rows[0]) throw new ForbiddenException('Account not found');

    const hasGps = dto.lat !== undefined && dto.lng !== undefined;
    const result = await this.db.query(
      `INSERT INTO public.properties (account_id, property_type, name, description, country, city, town, area, street, gps, ownership_verified, star_rating, has_parking, has_wifi, has_pool, near_road, has_security, has_elevator, has_generator, has_water, pet_friendly)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               CASE WHEN $10::float8 IS NULL OR $11::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($11::float8, $10::float8), 4326) END,
               false, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
       RETURNING property_id`,
      [
        ba.rows[0].account_id,
        dto.propertyType,
        dto.name,
        dto.description || null,
        dto.country || 'CM',
        dto.city,
        dto.town,
        dto.area,
        dto.street || null,
        hasGps ? dto.lat : null,
        hasGps ? dto.lng : null,
        dto.starRating || null,
        dto.hasParking || false,
        dto.hasWifi || false,
        dto.hasPool || false,
        dto.nearRoad || false,
        dto.hasSecurity || false,
        dto.hasElevator || false,
        dto.hasGenerator || false,
        dto.hasWater || false,
        dto.petFriendly || false,
      ],
    );

    return this.getOwned(userId, result.rows[0].property_id);
  }

  async listAll(query?: ListPropertiesDto): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(query?.page, query?.limit);
    const conditions = ['p.archived_at IS NULL', PROPERTY_VISIBLE];
    const params: unknown[] = [];
    if (query?.propertyType) {
      params.push(query.propertyType);
      conditions.push(`p.property_type = $${params.length}`);
    }
    if (query?.city) {
      params.push(query.city);
      conditions.push(`lower(p.city) = lower($${params.length})`);
    }
    if (query?.q) {
      params.push(`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const n = params.length;
      conditions.push(`(p.name ILIKE $${n} OR p.area ILIKE $${n} OR p.town ILIKE $${n} OR p.city ILIKE $${n})`);
    }
    const where = conditions.join(' AND ');

    const count = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM public.properties p JOIN public.business_accounts ba ON ba.account_id = p.account_id WHERE ${where}`,
      params,
    );
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT ${PUBLIC_COLUMNS} FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       ${CHEAPEST_UNIT_JOIN}
       WHERE ${where}
       ORDER BY p.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  /** Distinct cities that have at least one live listing, for search filters. */
  async listCities(): Promise<string[]> {
    const result = await this.db.query(
      `SELECT DISTINCT initcap(p.city) AS city FROM public.properties p JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE p.archived_at IS NULL AND ${PROPERTY_VISIBLE} ORDER BY 1`,
    );
    return result.rows.map((r) => r.city as string);
  }

  async listMine(userId: string, pagination?: PaginationDto): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(pagination?.page, pagination?.limit);
    const count = await this.db.query(
      `SELECT COUNT(*)::int as total FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ba.user_id = $1 AND p.archived_at IS NULL`,
      [userId],
    );
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT ${OWNER_COLUMNS} FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       ${CHEAPEST_UNIT_JOIN}
       WHERE ba.user_id = $1 AND p.archived_at IS NULL
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  async getById(propertyId: string) {
    const result = await this.db.query(
      `SELECT ${PUBLIC_COLUMNS} FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       ${CHEAPEST_UNIT_JOIN}
       WHERE p.property_id = $1 AND p.archived_at IS NULL AND ${PROPERTY_VISIBLE}`,
      [propertyId],
    );
    if (!result.rows[0]) throw new NotFoundException('Property not found');
    return result.rows[0];
  }

  /** The owner's view of one of their properties, including the precise address. */
  async getOwned(userId: string, propertyId: string) {
    const result = await this.db.query(
      `SELECT ${OWNER_COLUMNS}, ba.user_id AS owner_id FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       ${CHEAPEST_UNIT_JOIN}
       WHERE p.property_id = $1 AND p.archived_at IS NULL`,
      [propertyId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Property not found');
    if (row.owner_id !== userId) throw new ForbiddenException('You do not own this property');
    delete row.owner_id;
    return row;
  }

  async update(userId: string, propertyId: string, dto: UpdatePropertyDto) {
    await this.getOwned(userId, propertyId);

    const fields: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      fields.push(`${column} = $${values.length}`);
    };

    if (dto.name !== undefined) set('name', dto.name);
    if (dto.description !== undefined) set('description', dto.description || null);
    if (dto.city !== undefined) set('city', dto.city);
    if (dto.town !== undefined) set('town', dto.town);
    if (dto.area !== undefined) set('area', dto.area);
    if (dto.street !== undefined) set('street', dto.street || null);
    if (dto.starRating !== undefined) set('star_rating', dto.starRating || null);
    for (const [key, column] of Object.entries(AMENITY_COLUMNS)) {
      const value = (dto as Record<string, unknown>)[key];
      if (value !== undefined) set(column, Boolean(value));
    }
    if (dto.lat !== undefined && dto.lng !== undefined) {
      values.push(dto.lng, dto.lat);
      fields.push(`gps = ST_SetSRID(ST_MakePoint($${values.length - 1}::float8, $${values.length}::float8), 4326)`);
    }
    if (dto.houseRules !== undefined) set('house_rules', dto.houseRules.map((r) => r.trim()).filter(Boolean));
    // Times are practical details, not content: they don't send a hotel back to review.
    const contentChanged = fields.length > 0;
    if (dto.checkInFrom !== undefined) set('check_in_from', dto.checkInFrom || null);
    if (dto.checkOutBy !== undefined) set('check_out_by', dto.checkOutBy || null);

    const before = await this.db.query(`SELECT property_type, review_status FROM public.properties WHERE property_id = $1`, [propertyId]);
    const isHotel = before.rows[0]?.property_type === 'hotel';
    if (!isHotel && (dto.checkInFrom !== undefined || dto.checkOutBy !== undefined || dto.houseRules !== undefined)) {
      throw new BadRequestException('Check-in times and house rules are for hotels');
    }

    if (fields.length > 0) {
      // Content changes go back to review (issue #55): a hotel as a whole, or the
      // homes of a building, since they show the building's details.
      if (contentChanged && isHotel && before.rows[0]?.review_status !== 'pending_review') {
        fields.push(`review_status = 'pending_review'`, `review_note = NULL`, `submitted_at = now()`);
      }
      values.push(propertyId);
      await this.db.query(
        `UPDATE public.properties SET ${fields.join(', ')}, updated_at = now()
         WHERE property_id = $${values.length} AND archived_at IS NULL`,
        values,
      );
      if (contentChanged && !isHotel) {
        await this.db.query(
          `UPDATE public.rentable_units SET review_status = 'pending_review', review_note = NULL, submitted_at = now(), updated_at = now()
           WHERE property_id = $1 AND archived_at IS NULL AND review_status <> 'pending_review'`,
          [propertyId],
        );
      }
    }
    return this.getOwned(userId, propertyId);
  }

  /** Archives, never deletes: bookings and invoices keep pointing at the row. */
  async archive(userId: string, propertyId: string) {
    await this.getOwned(userId, propertyId);
    await this.db.query(
      `UPDATE public.properties SET archived_at = now(), updated_at = now() WHERE property_id = $1`,
      [propertyId],
    );
    await this.db.query(
      `UPDATE public.rentable_units SET archived_at = now(), updated_at = now()
       WHERE property_id = $1 AND archived_at IS NULL`,
      [propertyId],
    );
    return { message: 'Property archived' };
  }
}
