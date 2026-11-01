import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePropertyDto } from './dto/createPropertyDto.js';
import { PaginationDto, PaginatedResult } from '../common/dto/pagination.dto.js';
import { getPaginationParams, paginate } from '../common/pagination.helper.js';

@Injectable()
export class PropertyService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreatePropertyDto) {
    const ba = await this.db.query(
      `SELECT account_id, verification_status FROM public.business_accounts WHERE user_id = $1`,
      [userId],
    );
    if (!ba.rows[0]) {
      throw new ForbiddenException('Business account required to list properties');
    }
    if (ba.rows[0].verification_status !== 'verified') {
      throw new ForbiddenException('Business account must be verified');
    }

    const country = dto.country || 'CM';
    let gps = null;
    if (dto.lat !== undefined && dto.lng !== undefined) {
      gps = `SRID=4326;POINT(${dto.lng} ${dto.lat})`;
    }

    const result = await this.db.query(
      `INSERT INTO public.properties (account_id, property_type, name, description, country, city, town, area, street, gps, ownership_verified, star_rating, has_parking, has_wifi, has_pool, near_road, has_security, has_elevator, has_generator, has_water, pet_friendly)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${gps ? `ST_GeomFromEWKT($10)` : 'NULL'}, false, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING *`,
      gps
        ? [
            ba.rows[0].account_id,
            dto.propertyType,
            dto.name,
            dto.description || null,
            country,
            dto.city,
            dto.town,
            dto.area,
            dto.street || null,
            gps,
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
          ]
        : [
            ba.rows[0].account_id,
            dto.propertyType,
            dto.name,
            dto.description || null,
            country,
            dto.city,
            dto.town,
            dto.area,
            dto.street || null,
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

    return result.rows[0];
  }

  async listAll(pagination?: PaginationDto): Promise<PaginatedResult<any>> {
    const { page, limit, offset } = getPaginationParams(pagination?.page, pagination?.limit);
    const count = await this.db.query(
      `SELECT COUNT(*)::int as total FROM public.properties WHERE archived_at IS NULL`,
    );
    const totalItems = count.rows[0]?.total || 0;
    const result = await this.db.query(
      `SELECT p.*, ba.business_name FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE p.archived_at IS NULL
       ORDER BY p.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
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
      `SELECT p.*, ba.business_name FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ba.user_id = $1 AND p.archived_at IS NULL
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return paginate(result.rows, totalItems, page, limit);
  }

  async getById(propertyId: string) {
    const result = await this.db.query(
      `SELECT p.*, ba.business_name, ba.user_id as owner_id FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE p.property_id = $1 AND p.archived_at IS NULL`,
      [propertyId],
    );
    if (!result.rows[0]) throw new NotFoundException('Property not found');
    return result.rows[0];
  }
}
