/**
 * Password reset requests, against a running server and Postgres.
 *
 *   E2E_API_URL=http://localhost:4000 npm run test:e2e
 *
 * Skipped when E2E_API_URL is not set.
 */

const API = process.env.E2E_API_URL;

async function post(url: string, body: unknown) {
  const res = await fetch(`${API}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe.skipIf(!API)('Auth: forgot password (e2e)', () => {
  it('never returns the reset token, and answers the same with or without an account', async () => {
    const email = `e2e.reset.${Date.now()}@annorent.test`;
    expect((await post('/auth/register', { name: 'E2E Reset', email, password: 'GuestPass123' })).status).toBe(201);

    const known = await post('/auth/forgot-password', { email });
    const unknown = await post('/auth/forgot-password', { email: `nobody.${Date.now()}@annorent.test` });

    expect(known.status).toBe(unknown.status);
    expect(known.body).toEqual(unknown.body);
    expect(Object.keys(known.body)).toEqual(['message']);
  });
});

describe.skipIf(!API)('Auth: register (e2e)', () => {
  const stamp = Date.now();
  const register = (tag: string, phoneNumber: unknown) =>
    post('/auth/register', { name: 'E2E Phone', email: `e2e.${tag}.${stamp}@annorent.test`, password: 'GuestPass123', phoneNumber });

  it('a phone number already in use is a 409, not a 500', async () => {
    const phone = `+2376${String(stamp).slice(-8)}`;
    expect((await register('phone1', phone)).status).toBe(201);
    const again = await register('phone2', ` ${phone} `);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('Phone number already registered');
  });

  it('a blank phone number is no phone number, so it never collides', async () => {
    const first = await register('blank1', '');
    const second = await register('blank2', '   ');
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.user.phoneNumber).toBeNull();
  });
});
