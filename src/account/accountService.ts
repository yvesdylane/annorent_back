import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { UpdateBusinessDto, UpdateNotificationsDto, UpdateProfileDto } from './dto/accountDtos.js';

export const NOTIFICATION_DEFAULTS = { newMessages: true, bookingUpdates: true, savedSearchAlerts: false, productNews: false };
export type NotificationPrefs = typeof NOTIFICATION_DEFAULTS;

/** Only the columns a dto sets: [sql fragments, values], numbered from `start`. */
function setClause(map: Record<string, string>, dto: object, start = 1): [string[], unknown[]] {
  const parts: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of Object.entries(map)) {
    const value = (dto as Record<string, unknown>)[key];
    if (value === undefined) continue;
    const text = typeof value === 'string' ? value.trim() : value;
    parts.push(`${column} = $${start + values.length}`);
    values.push(text === '' ? null : text);
  }
  return [parts, values];
}

@Injectable()
export class AccountService {
  constructor(private readonly db: DatabaseService) {}

  async getProfile(userId: string) {
    const result = await this.db.query(`SELECT name, email, phone_number AS "phoneNumber", city FROM public.users WHERE user_id = $1`, [userId]);
    if (!result.rows[0]) throw new NotFoundException('Account not found');
    return result.rows[0];
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const [parts, values] = setClause({ name: 'name', email: 'email', phoneNumber: 'phone_number', city: 'city' }, dto);
    if (parts.length) {
      try {
        await this.db.query(`UPDATE public.users SET ${parts.join(', ')}, updated_at = now() WHERE user_id = $${values.length + 1}`, [...values, userId]);
      } catch (error: any) {
        if (error?.code === '23505') {
          throw new ConflictException(String(error.constraint ?? '').includes('phone') ? 'This phone number is already used by another account' : 'This email is already used by another account');
        }
        throw error;
      }
    }
    return this.getProfile(userId);
  }

  async getBusiness(userId: string) {
    const result = await this.db.query(
      `SELECT business_name AS "businessName", contact_email AS "contactEmail", contact_phone AS "contactPhone", whatsapp, city, about
       FROM public.business_accounts WHERE user_id = $1`,
      [userId],
    );
    if (!result.rows[0]) throw new NotFoundException('No business account yet: it is created when your verification is approved');
    return result.rows[0];
  }

  async updateBusiness(userId: string, dto: UpdateBusinessDto) {
    await this.getBusiness(userId);
    const [parts, values] = setClause(
      { businessName: 'business_name', contactEmail: 'contact_email', contactPhone: 'contact_phone', whatsapp: 'whatsapp', city: 'city', about: 'about' },
      dto,
    );
    if (parts.length) {
      await this.db.query(`UPDATE public.business_accounts SET ${parts.join(', ')}, updated_at = now() WHERE user_id = $${values.length + 1}`, [...values, userId]);
    }
    return this.getBusiness(userId);
  }

  async getNotifications(userId: string): Promise<NotificationPrefs> {
    const result = await this.db.query(`SELECT notification_prefs FROM public.users WHERE user_id = $1`, [userId]);
    return { ...NOTIFICATION_DEFAULTS, ...(result.rows[0]?.notification_prefs ?? {}) };
  }

  async updateNotifications(userId: string, dto: UpdateNotificationsDto): Promise<NotificationPrefs> {
    const patch = Object.fromEntries(Object.entries(dto).filter(([key, v]) => key in NOTIFICATION_DEFAULTS && typeof v === 'boolean'));
    await this.db.query(`UPDATE public.users SET notification_prefs = notification_prefs || $1::jsonb, updated_at = now() WHERE user_id = $2`, [JSON.stringify(patch), userId]);
    return this.getNotifications(userId);
  }
}
