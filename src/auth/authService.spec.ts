import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './authService.js';

/**
 * Refresh-token lifecycle against an in-memory stand-in for the
 * refresh_tokens table. The JWTs are real (signed with @nestjs/jwt), so this
 * also covers the bcrypt 72-byte problem: two tokens for the same user share
 * their first 72 bytes.
 */

type Row = { token_id: string; user_id: string; token_hash: string; expires_at: Date; revoked_at: Date | null };

class FakeDb {
  rows: Row[] = [];
  private nextId = 1;

  async query(sql: string, params: unknown[] = []) {
    const text = sql.replace(/\s+/g, ' ');
    if (text.startsWith('INSERT INTO public.refresh_tokens')) {
      const [user_id, token_hash, , expires_at] = params as [string, string, string, Date];
      this.rows.push({ token_id: String(this.nextId++), user_id, token_hash, expires_at, revoked_at: null });
      return { rows: [] };
    }
    if (text.includes('UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id')) {
      for (const row of this.rows) if (row.user_id === params[0] && !row.revoked_at) row.revoked_at = new Date();
      return { rows: [] };
    }
    if (text.includes('UPDATE public.refresh_tokens SET revoked_at = now() WHERE token_id')) {
      for (const row of this.rows) if (row.token_id === params[0]) row.revoked_at = new Date();
      return { rows: [] };
    }
    if (text.startsWith('SELECT token_id FROM public.refresh_tokens')) {
      const [userId, hash] = params;
      const live = this.rows.find(
        (row) => row.user_id === userId && row.token_hash === hash && !row.revoked_at && row.expires_at > new Date(),
      );
      return { rows: live ? [{ token_id: live.token_id }] : [] };
    }
    if (text.startsWith('UPDATE public.users SET last_active_at')) return { rows: [] };
    throw new Error(`Unexpected query in test: ${text}`);
  }

  live(userId: string) {
    return this.rows.filter((row) => row.user_id === userId && !row.revoked_at);
  }
}

const user = {
  userId: '11111111-1111-4111-8111-111111111111',
  name: 'Awa',
  email: 'awa@example.cm',
  role: 'tenant',
  passwordHash: '',
};

describe('AuthService refresh tokens', () => {
  let db: FakeDb;
  let auth: AuthService;

  beforeEach(async () => {
    db = new FakeDb();
    user.passwordHash = await bcrypt.hash('OwnerPass123', 4);
    const users = {
      findByEmail: async (email: string) => (email === user.email ? user : null),
      findById: async (id: string) => (id === user.userId ? user : null),
      toPublicUser: (u: typeof user) => ({ userId: u.userId, name: u.name, email: u.email, role: u.role }),
    };
    auth = new AuthService(users as never, new JwtService(), db as never, {} as never);
  });

  const login = () => auth.login({ email: user.email, password: 'OwnerPass123' });

  it('stores a SHA-256 of the token, never bcrypt', async () => {
    await login();
    expect(db.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rotates: a refresh returns the user and a new token, and the old one stops working', async () => {
    const first = await login();
    const second = await auth.refresh(first.refreshToken);
    expect(second.user.userId).toBe(user.userId);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    // Same user, so the two JWTs share their first 72 bytes: bcrypt would have accepted this.
    expect(first.refreshToken.slice(0, 72)).toBe(second.refreshToken.slice(0, 72));
    await expect(auth.refresh(first.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('treats a replayed token as theft and revokes every session of the user', async () => {
    const first = await login();
    const second = await auth.refresh(first.refreshToken);
    await expect(auth.refresh(first.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.live(user.userId)).toHaveLength(0);
    await expect(auth.refresh(second.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logout revokes the presented token and is idempotent', async () => {
    const session = await login();
    await expect(auth.logout(session.refreshToken)).resolves.toEqual({ message: 'Logged out' });
    await expect(auth.refresh(session.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.logout(session.refreshToken)).resolves.toEqual({ message: 'Logged out' });
    await expect(auth.logout('not-a-jwt')).resolves.toEqual({ message: 'Logged out' });
  });

  it('rejects garbage and tokens signed with the wrong secret', async () => {
    await expect(auth.refresh('not-a-jwt')).rejects.toBeInstanceOf(UnauthorizedException);
    const forged = new JwtService().sign({ sub: user.userId }, { secret: 'someone-else' });
    await expect(auth.refresh(forged)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('two tokens issued in the same second still differ', async () => {
    const a = await login();
    const b = await login();
    expect(a.refreshToken).not.toBe(b.refreshToken);
  });
});
