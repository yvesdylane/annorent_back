/**
 * Admin overview (issue #63) against a running server and Postgres.
 *
 *   E2E_API_URL=http://localhost:4000 E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm run test:e2e
 *
 * Skipped when E2E_API_URL is not set.
 */

const API = process.env.E2E_API_URL;
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';

async function call(method: string, url: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API}${url}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

describe.skipIf(!API)('Admin overview (e2e)', () => {
  const stamp = Date.now();
  let admin = '';
  let guest = '';

  beforeAll(async () => {
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
  });

  it('counts live data and lists recent activity, for admins only', async () => {
    const before = (await call('GET', '/admin/overview', undefined, admin)).body;
    guest = (await call('POST', '/auth/register', { name: `E2E Newcomer ${stamp}`, email: `e2e.ov.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    const owner = (await call('POST', '/auth/register', { name: `E2E Overview Owner ${stamp}`, email: `e2e.ov.owner.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    const building = await call('POST', '/properties', { propertyType: 'building', name: `Résidence overview ${stamp}`, city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    await call('POST', '/rentable-units', { propertyId: building.body.property_id, name: 'Flat O', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 100000, capacity: 2 }, owner);

    const after = (await call('GET', '/admin/overview', undefined, admin)).body;
    expect(after.users).toBe(before.users + 2);
    expect(after.pending_moderation).toBe(before.pending_moderation + 1);
    for (const k of ['active_listings', 'pending_verification', 'open_complaints']) expect(typeof after[k]).toBe('number');
    expect(after.signups_by_month).toHaveLength(6);
    expect(after.signups_by_month[5].month).toBe(new Date().toISOString().slice(0, 7));
    expect(after.signups_by_month[5].count).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(after.listings_by_city)).toBe(true);
    expect(after.activity.length).toBeLessThanOrEqual(8);
    expect(after.activity[0]).toMatchObject({ actor: `E2E Overview Owner ${stamp}`, action: 'submitted for review', target: `Flat O · Résidence overview ${stamp}` });
    expect(after.activity.some((a: any) => a.actor === `E2E Newcomer ${stamp}` && a.action === 'joined Annorent')).toBe(true);

    expect((await call('GET', '/admin/overview', undefined, guest)).status).toBe(403);
    expect((await call('GET', '/admin/overview')).status).toBe(401);
  });
});
