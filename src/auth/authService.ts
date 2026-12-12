import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { UserService } from '../users/userService.js';
import { DatabaseService } from '../db/databaseService.js';
import { jwtConstants } from './constants.js';
import { RegisterDto } from './dto/registerDto.js';
import { LoginDto } from './dto/loginDto.js';
import { VerificationStatus, UserRole } from '../models/Enums.js';
import type { PublicUser, User } from '../models/User.js';
import { EmailService } from '../email/emailService.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly db: DatabaseService,
    private readonly emailService: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: PublicUser; accessToken: string; refreshToken: string }> {
    const existing = await this.userService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const role = UserRole.Tenant;

    const user = await this.userService.createUser({
      name: dto.name,
      email: dto.email,
      phoneNumber: dto.phoneNumber ?? null,
      passwordHash,
      role: role as any,
      kycStatus: VerificationStatus.Pending,
    });

    const { accessToken, refreshToken } = await this.issueTokens(user);
    return { user: this.userService.toPublicUser(user), accessToken, refreshToken };
  }

  async login(dto: LoginDto): Promise<{ user: PublicUser; accessToken: string; refreshToken: string }> {
    const user = await this.userService.findByEmail(dto.email);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }
    AuthService.assertNotSuspended(user);

    const { accessToken, refreshToken } = await this.issueTokens(user);
    return { user: this.userService.toPublicUser(user), accessToken, refreshToken };
  }

  /**
   * Rotates a refresh token. The token must verify AND match a stored,
   * unrevoked, unexpired row: a revoked token (logged out, already rotated)
   * is refused even though its signature is still valid. Presenting a token
   * that verifies but matches no live row revokes every session of that user,
   * since it means an old token is being replayed.
   */
  async refresh(refreshToken: string): Promise<{ user: PublicUser; accessToken: string; refreshToken: string }> {
    const payload = this.verifyRefreshToken(refreshToken);
    const live = await this.findLiveRefreshToken(payload.sub, refreshToken);
    if (!live) {
      await this.revokeRefreshTokensForUser(payload.sub);
      throw new UnauthorizedException('Invalid refresh token');
    }
    const user = await this.userService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (user.suspendedAt) {
      await this.revokeRefreshTokensForUser(payload.sub);
      throw new UnauthorizedException('This account is suspended');
    }
    const tokens = await this.issueTokens(user);
    return { user: this.userService.toPublicUser(user), ...tokens };
  }

  /** Revokes the presented refresh token. Idempotent: an unknown or expired token is not an error. */
  async logout(refreshToken: string): Promise<{ message: string }> {
    let payload: { sub: string } | null = null;
    try {
      payload = this.verifyRefreshToken(refreshToken);
    } catch {
      return { message: 'Logged out' };
    }
    const live = await this.findLiveRefreshToken(payload.sub, refreshToken);
    if (live) {
      await this.db.query(`UPDATE public.refresh_tokens SET revoked_at = now() WHERE token_id = $1`, [live]);
    }
    return { message: 'Logged out' };
  }

  private verifyRefreshToken(refreshToken: string): { sub: string } {
    try {
      return this.jwtService.verify(refreshToken, { secret: jwtConstants.refreshSecret });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  private async findLiveRefreshToken(userId: string, refreshToken: string): Promise<string | null> {
    const result = await this.db.query(
      `SELECT token_id FROM public.refresh_tokens
       WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > now()`,
      [userId, this.hashRefreshToken(refreshToken)],
    );
    return (result.rows[0]?.token_id as string | undefined) ?? null;
  }

  /**
   * SHA-256, not bcrypt: bcrypt only reads the first 72 bytes, and every JWT
   * for the same user shares its first 72 bytes (header + `sub`), so a bcrypt
   * compare accepted any of that user's refresh tokens, revoked ones included.
   * Refresh tokens are long random-signed strings, so a fast hash is enough.
   */
  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async findUserById(userId: string): Promise<User | null> {
    return this.userService.findById(userId);
  }

  async findOrCreateGoogleUser(profile: { email?: string; name: string; providerId: string }): Promise<User> {
    if (!profile.email) {
      throw new UnauthorizedException('Google account must have an email');
    }

    const existingByProvider = await this.db.query(
      `SELECT user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at, provider, provider_id
       FROM public.users
       WHERE provider = 'google' AND provider_id = $1`,
      [profile.providerId],
    );

    if (existingByProvider.rows[0]) {
      return existingByProvider.rows[0] as User;
    }

    const existingByEmail = await this.userService.findByEmail(profile.email);
    if (existingByEmail) {
      if (existingByEmail.role === 'admin') {
        throw new UnauthorizedException('Account already exists');
      }
      const linked = await this.db.query(
        `UPDATE public.users
         SET provider = 'google', provider_id = $2
         WHERE user_id = $1
         RETURNING user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at`,
        [existingByEmail.userId, profile.providerId],
      );
      return (linked.rows[0] as User) || existingByEmail;
    }

    const result = await this.db.query(
      `INSERT INTO public.users (name, email, password_hash, role, kyc_status, provider, provider_id)
       VALUES ($1, $2, NULL, $3, $4, 'google', $5)
       RETURNING user_id, name, email, phone_number, password_hash, role, kyc_status, created_at, updated_at`,
      [profile.name, profile.email, UserRole.Tenant, VerificationStatus.Pending, profile.providerId],
    );

    return result.rows[0] as User;
  }

  async loginGoogleUser(user: User): Promise<{ user: PublicUser; accessToken: string; refreshToken: string }> {
    const current = await this.userService.findById((user as any).userId || (user as any).user_id);
    if (current) AuthService.assertNotSuspended(current);
    const { accessToken, refreshToken } = await this.issueTokens(user);
    return { user: this.userService.toPublicUser(user), accessToken, refreshToken };
  }

  private async issueTokens(user: User): Promise<{ accessToken: string; refreshToken: string }> {
    const userId = (user as any).userId || (user as any).user_id;
    const payload = { sub: userId, email: user.email, role: user.role };
    const accessToken = this.jwtService.sign(payload, {
      secret: jwtConstants.accessSecret,
      expiresIn: jwtConstants.accessExpiresIn as any,
    });
    const refreshToken = this.jwtService.sign({ ...payload, jti: this.generateUuid() }, {
      secret: jwtConstants.refreshSecret,
      expiresIn: jwtConstants.refreshExpiresIn as any,
    });
    await this.revokeRefreshTokensForUser(userId);
    await this.storeRefreshToken(userId, refreshToken);
    await this.db.query(`UPDATE public.users SET last_active_at = now() WHERE user_id = $1`, [userId]);
    return { accessToken, refreshToken };
  }

  /** A suspended account can't sign in (issue #57). Checked after the password, so it reveals nothing to strangers. */
  static assertNotSuspended(user: User): void {
    if (user.suspendedAt) {
      throw new ForbiddenException('This account is suspended. Contact Annorent support if you think this is a mistake.');
    }
  }

  private async storeRefreshToken(userId: string, token: string): Promise<void> {
    const tokenHash = this.hashRefreshToken(token);
    const familyId = this.generateUuid();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.db.query(
      `INSERT INTO public.refresh_tokens (user_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [userId, tokenHash, familyId, expiresAt],
    );
  }

  private async revokeRefreshTokensForUser(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
  }

  /** Same answer whether or not the account exists; the token only ever leaves by email. */
  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const response = { message: 'If an account with that email exists, a password reset link has been sent' };
    const user = await this.userService.findByEmail(email);
    if (!user) {
      return response;
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = await bcrypt.hash(token, 10);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const userId = (user as any).userId || (user as any).user_id;
    await this.db.query(
      `INSERT INTO public.password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt],
    );

    try {
      await this.emailService.sendPasswordResetEmail(user.email, token);
    } catch (err) {
      console.error('[AuthService] Failed to send reset email:', err);
    }

    return response;
  }

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    if (!token || !newPassword) {
      throw new UnauthorizedException('Invalid or expired password reset token');
    }
    const result = await this.db.query(
      `SELECT token_id, user_id, token_hash, expires_at, used_at
       FROM public.password_reset_tokens
       WHERE expires_at > now() AND used_at IS NULL`,
      [],
    );

    let tokenRecord: any = null;
    for (const row of result.rows) {
      try {
        const valid = await bcrypt.compare(token, row.token_hash);
        if (valid) {
          tokenRecord = row;
          break;
        }
      } catch {
        continue;
      }
    }

    if (!tokenRecord) {
      throw new UnauthorizedException('Invalid or expired password reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const userId = tokenRecord.user_id;
    await this.db.query(
      `UPDATE public.users SET password_hash = $1, updated_at = now() WHERE user_id = $2`,
      [passwordHash, userId],
    );
    await this.db.query(
      `UPDATE public.password_reset_tokens SET used_at = now() WHERE token_id = $1`,
      [tokenRecord.token_id],
    );
    await this.revokeRefreshTokensForUser(userId);

    return { message: 'Password has been reset successfully' };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<{ message: string }> {
    const user = await this.userService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (!user.passwordHash) {
      throw new UnauthorizedException('Cannot change password for accounts without a password');
    }
    if (!currentPassword || !newPassword) {
      throw new UnauthorizedException('Current password and new password are required');
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.db.query(
      `UPDATE public.users SET password_hash = $1, updated_at = now() WHERE user_id = $2`,
      [passwordHash, userId],
    );
    await this.revokeRefreshTokensForUser(userId);

    return { message: 'Password has been changed successfully' };
  }

  async setPassword(userId: string, newPassword: string, confirmPassword: string): Promise<{ message: string }> {
    if (!newPassword || !confirmPassword) {
      throw new UnauthorizedException('New password and confirm password are required');
    }
    if (newPassword !== confirmPassword) {
      throw new UnauthorizedException('Passwords do not match');
    }
    const user = await this.userService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (user.passwordHash) {
      throw new UnauthorizedException('Password already exists. Use change-password instead.');
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.db.query(
      `UPDATE public.users SET password_hash = $1, updated_at = now() WHERE user_id = $2`,
      [passwordHash, userId],
    );
    await this.revokeRefreshTokensForUser(userId);
    return { message: 'Password has been set successfully' };
  }

  // Admin login removed - use POST /auth/login with admin credentials from env (auto-seeded on startup)

  private generateUuid(): string {
    return randomUUID();
  }
}
