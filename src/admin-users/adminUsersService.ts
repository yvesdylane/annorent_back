import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';

/**
 * Admin account management (issue #57). Suspension blocks sign-in, ends open
 * sessions and hides the account's listings (see common/visibility.ts).
 * Revoking verification hides the listings but lets the owner keep working on them.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
  ) {}

  async list() {
    const result = await this.db.query(
      `SELECT u.user_id, u.name, u.email, u.phone_number, u.city, u.role, u.created_at, u.last_active_at,
              u.suspended_at, u.suspension_reason,
              ba.verification_status, ba.revocation_reason,
              COALESCE(l.homes, 0)::int AS homes, COALESCE(l.hotels, 0)::int AS hotels,
              COALESCE(l.homes, 0)::int + COALESCE(l.hotels, 0)::int AS listings
       FROM public.users u
       LEFT JOIN public.business_accounts ba ON ba.user_id = u.user_id
       LEFT JOIN LATERAL (
         SELECT COUNT(ru.unit_id) FILTER (WHERE p.property_type <> 'hotel') AS homes,
                COUNT(DISTINCT p.property_id) FILTER (WHERE p.property_type = 'hotel') AS hotels
         FROM public.properties p
         LEFT JOIN public.rentable_units ru ON ru.property_id = p.property_id
         WHERE p.account_id = ba.account_id
       ) l ON true
       WHERE u.role <> 'admin'
       ORDER BY u.created_at DESC`,
    );
    return result.rows;
  }

  async suspend(userId: string, adminId: string, reason: string) {
    const user = await this.target(userId, adminId);
    if (user.suspended_at) throw new ConflictException('This account is already suspended');
    await this.db.query(
      `UPDATE public.users SET suspended_at = now(), suspension_reason = $2, suspended_by = $3, updated_at = now() WHERE user_id = $1`,
      [userId, reason, adminId],
    );
    await this.db.query(`UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
    await this.email.sendNotification(
      user.email,
      'Your Annorent account is suspended',
      `Hello ${user.name},\n\nAn administrator suspended your Annorent account. You can't sign in, and your listings are hidden.\n\nReason: ${reason}\n\nReply to this email if you think this is a mistake.`,
    );
    return this.one(userId);
  }

  async reactivate(userId: string, adminId: string) {
    const user = await this.target(userId, adminId);
    if (!user.suspended_at) throw new ConflictException('This account is not suspended');
    await this.db.query(
      `UPDATE public.users SET suspended_at = NULL, suspension_reason = NULL, suspended_by = NULL, updated_at = now() WHERE user_id = $1`,
      [userId],
    );
    await this.email.sendNotification(user.email, 'Your Annorent account is active again', `Hello ${user.name},\n\nYour Annorent account is active again. You can sign in as before.`);
    return this.one(userId);
  }

  async revokeVerification(userId: string, adminId: string, reason: string) {
    const user = await this.target(userId, adminId);
    if (user.verification_status !== 'verified') throw new ConflictException('This account is not verified');
    await this.setVerification(userId, 'revoked', reason);
    await this.email.sendNotification(
      user.email,
      'Your Annorent verification was withdrawn',
      `Hello ${user.name},\n\nAn administrator withdrew your owner verification. Your listings are hidden until it is restored; you can still edit them.\n\nReason: ${reason}`,
    );
    return this.one(userId);
  }

  async restoreVerification(userId: string, adminId: string) {
    const user = await this.target(userId, adminId);
    if (user.verification_status !== 'revoked') throw new ConflictException('Only a withdrawn verification can be restored');
    await this.setVerification(userId, 'verified', null);
    await this.email.sendNotification(user.email, 'Your Annorent verification is restored', `Hello ${user.name},\n\nYour owner verification is restored. Approved listings are visible again.`);
    return this.one(userId);
  }

  /** One statement, so the business account and the user never disagree. */
  private async setVerification(userId: string, status: 'verified' | 'revoked', reason: string | null) {
    await this.db.query(
      `WITH ba AS (
         UPDATE public.business_accounts SET verification_status = $2::verification_status, revocation_reason = $3, updated_at = now() WHERE user_id = $1
       )
       UPDATE public.users SET kyc_status = $2::verification_status, updated_at = now() WHERE user_id = $1`,
      [userId, status, reason],
    );
  }

  private async one(userId: string) {
    const row = (await this.list()).find((u) => u.user_id === userId);
    if (!row) throw new NotFoundException('User not found');
    return row;
  }

  /** The account an admin acts on: exists, isn't an admin, isn't the admin themselves. */
  private async target(userId: string, adminId: string) {
    if (userId === adminId) throw new BadRequestException("You can't change your own account here");
    const result = await this.db.query(
      `SELECT u.user_id, u.name, u.email, u.role, u.suspended_at, ba.verification_status
       FROM public.users u LEFT JOIN public.business_accounts ba ON ba.user_id = u.user_id
       WHERE u.user_id = $1`,
      [userId],
    );
    const user = result.rows[0];
    if (!user) throw new NotFoundException('User not found');
    if (user.role === 'admin') throw new BadRequestException("Administrator accounts can't be changed here");
    return user;
  }
}
