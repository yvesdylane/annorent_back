import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePropertyDto } from './dto/createPropertyDto.js';

@Injectable()
export class PropertyService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreatePropertyDto) {
    // Get business account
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
      `INSERT INTO public.properties (account_id, property_type, name, description, country, city, town, area, street, gps, ownership_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${gps ? `ST_GeomFromEWKT($10)` : 'NULL'}, false)
       RETURNING *`,
      gps
        ? [ba.rows[0].account_id, dto.propertyType, dto.name, dto.description || null, country, dto.city, dto.town, dto.area, dto.street || null, gps]
        : [ba.rows[0].account_id, dto.propertyType, dto.name, dto.description || null, country, dto.city, dto.town, dto.area, dto.street || null],
    );

    return result.rows[0];
  }

  async listAll() {
    const result = await this.db.query(
      `SELECT p.*, ba.business_name FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE p.archived_at IS NULL
       ORDER BY p.created_at DESC`,
    );
    return result.rows;
  }

  async listMine(userId: string) {
    const result = await this.db.query(
      `SELECT p.*, ba.business_name FROM public.properties p
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE ba.user_id = $1 AND p.archived_at IS NULL
       ORDER BY p.created_at DESC`,
      [userId],
    );
    return result.rows;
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
