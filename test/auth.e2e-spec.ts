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
