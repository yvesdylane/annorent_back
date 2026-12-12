import { ConflictException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import type { PublicUser, User } from '../models/User.js';
import type { StoredUserRole, VerificationStatus } from '../models/Enums.js';

function mapUser(row: any): User {
  if (!row) return row;
  return {
    userId: row.user_id || row.userId,
    name: row.name,
    email: row.email,
    phoneNumber: row.phone_number ?? row.phoneNumber ?? null,
    passwordHash: row.password_hash ?? row.passwordHash ?? null,
    role: row.role,
    kycStatus: row.kyc_status ?? row.kycStatus,
    createdAt: row.created_at ?? row.createdAt,
    updatedAt: row.updated_at ?? row.updatedAt,
    suspendedAt: row.suspended_at ?? null,
  } as User;
}

@Injectable()
export class UserService {
  constructor(private readonly db: DatabaseService) {}

  async createUser(params: {
    name: string;
    email: string;
    phoneNumber?: string | null;
    passwordHash: string | null;
    role: StoredUserRole;
    kycStatus: VerificationStatus;
  }): Promise<User> {
    const result = await this.db.query(
      `INSERT INTO public.users (name, email, phone_number, password_hash, role, kyc_status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at`,
      [
        params.name,
        params.email,
        normalizePhone(params.phoneNumber),
        params.passwordHash,
        params.role,
        params.kycStatus,
      ],
    ).catch(rethrowUniqueViolation);
    return mapUser(result.rows[0]) as User;
  }

  async findByEmail(email: string): Promise<User | null> {
    const result = await this.db.query(
      `SELECT user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at, suspended_at
       FROM public.users
       WHERE lower(email) = lower($1)`,
      [email],
    );
    return result.rows[0] ? (mapUser(result.rows[0]) as User) : null;
  }

  async findById(userId: string): Promise<User | null> {
    const result = await this.db.query(
      `SELECT user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at, suspended_at
       FROM public.users
       WHERE user_id = $1`,
      [userId],
    );
    return result.rows[0] ? (mapUser(result.rows[0]) as User) : null;
  }

  toPublicUser(user: User): PublicUser {
    if (!user) return user;
    const { passwordHash: _passwordHash, suspendedAt: _suspendedAt, ...publicUser } = user as any;
    return publicUser as PublicUser;
  }
}

/** Trimmed phone number; blank means none, so it never collides with another account. */
export function normalizePhone(phone: string | null | undefined): string | null {
  const trimmed = phone?.trim();
  return trimmed ? trimmed : null;
}

const UNIQUE_MESSAGES: Record<string, string> = {
  users_email_key: 'Email already registered',
  users_phone_number_key: 'Phone number already registered',
};

/** A taken email or phone number is a 409, not a 500. */
export function rethrowUniqueViolation(err: any): never {
  if (err?.code === '23505' && UNIQUE_MESSAGES[err.constraint]) throw new ConflictException(UNIQUE_MESSAGES[err.constraint]);
  throw err;
}
