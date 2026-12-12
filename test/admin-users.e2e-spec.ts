/**
 * Admin users (issue #57) against a running server and Postgres:
 * list, suspend/reactivate, revoke/restore verification.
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

const png = () =>
  new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });

describe.skipIf(!API)('Admin users (e2e)', () => {
  const stamp = Date.now();
  const ownerEmail = `e2e.users.owner.${stamp}@annorent.test`;
  let owner = '';
  let ownerRefresh = '';
  let ownerId = '';
  let guest = '';
  let admin = '';
  let adminId = '';
  let homeId = '';

  const row = async () => ((await call('GET', '/admin/users', undefined, admin)).body as any[]).find((u) => u.user_id === ownerId);
  const isPublic = async () => (await call('GET', `/rentable-units/${homeId}`)).status === 200;

  beforeAll(async () => {
    const reg = await call('POST', '/auth/register', { name: 'E2E Managed Owner', email: ownerEmail, password: 'GuestPass123' });
    owner = reg.body.accessToken;
    ownerRefresh = reg.body.refreshToken;
    ownerId = reg.body.user.userId;
    guest = (await call('POST', '/auth/register', { name: 'E2E Bystander', email: `e2e.users.guest.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    const a = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    admin = a.body.accessToken;
    adminId = a.body.user.userId;

    const building = await call('POST', '/properties', { propertyType: 'building', name: `Résidence users ${stamp}`, city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    homeId = (await call('POST', '/rentable-units', { propertyId: building.body.property_id, name: 'Flat U', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 150000, capacity: 2 }, owner)).body.unit_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM9', fullLegalName: 'E2E Managed Owner', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P9' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    // KYC approval re-issues nothing: sign in again for an owner-role session.
    const again = await call('POST', '/auth/login', { email: ownerEmail, password: 'GuestPass123' });
    owner = again.body.accessToken;
    ownerRefresh = again.body.refreshToken;
  });

  it('lists accounts for admins only, with listings and verification', async () => {
    expect(await isPublic()).toBe(true);
    const list = (await call('GET', '/admin/users', undefined, admin)).body as any[];
    expect(list.some((u) => u.role === 'admin')).toBe(false);
    expect(await row()).toMatchObject({ name: 'E2E Managed Owner', email: ownerEmail, role: 'owner', verification_status: 'verified', homes: 1, hotels: 0, listings: 1, suspended_at: null });
    expect((await row()).last_active_at).toBeTruthy();
    expect((await call('GET', '/admin/users', undefined, guest)).status).toBe(403);
  });

  it('suspension blocks sign-in and open sessions, and hides listings', async () => {
    expect((await call('POST', `/admin/users/${ownerId}/suspend`, { reason: 'short' }, admin)).status).toBe(400);
    expect((await call('POST', `/admin/users/${adminId}/suspend`, { reason: 'Testing self suspension.' }, admin)).status).toBe(400);
    expect((await call('POST', `/admin/users/${ownerId}/suspend`, { reason: 'Reported for fake listings.' }, guest)).status).toBe(403);
    const s = await call('POST', `/admin/users/${ownerId}/suspend`, { reason: 'Reported for fake listings.' }, admin);
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ suspension_reason: 'Reported for fake listings.' });
    expect(s.body.suspended_at).toBeTruthy();
    expect((await call('POST', `/admin/users/${ownerId}/suspend`, { reason: 'Reported for fake listings.' }, admin)).status).toBe(409);

    expect((await call('GET', '/auth/me', undefined, owner)).status).toBe(401);
    expect((await call('POST', '/auth/refresh', { refreshToken: ownerRefresh })).status).toBe(401);
    const login = await call('POST', '/auth/login', { email: ownerEmail, password: 'GuestPass123' });
    expect(login.status).toBe(403);
    expect(login.body.message).toMatch(/suspended/);
    expect((await call('POST', '/auth/login', { email: ownerEmail, password: 'WrongPass123' })).status).toBe(401);
    expect(await isPublic()).toBe(false);

    expect((await call('POST', `/admin/users/${ownerId}/reactivate`, undefined, admin)).status).toBe(200);
    const back = await call('POST', '/auth/login', { email: ownerEmail, password: 'GuestPass123' });
    expect(back.status).toBe(201);
    owner = back.body.accessToken;
    expect(await isPublic()).toBe(true);
  });

  it('revoking verification hides listings but the owner keeps working', async () => {
    expect((await call('POST', `/admin/users/${ownerId}/restore-verification`, undefined, admin)).status).toBe(409);
    const r = await call('POST', `/admin/users/${ownerId}/revoke-verification`, { reason: 'Business licence expired.' }, admin);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ verification_status: 'revoked', revocation_reason: 'Business licence expired.' });
    expect(await isPublic()).toBe(false);
    const mine = ((await call('GET', '/rentable-units/mine?limit=100', undefined, owner)).body.items as any[]).find((u) => u.unit_id === homeId);
    expect(mine).toMatchObject({ owner_verification: 'revoked', visible: false });
    expect((await call('PUT', `/rentable-units/${homeId}`, { priceAmount: 155000 }, owner)).status).toBe(200);

    expect((await call('POST', `/admin/users/${ownerId}/restore-verification`, undefined, admin)).status).toBe(200);
    expect((await row()).verification_status).toBe('verified');
  });
});
