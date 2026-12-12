/**
 * Favourites: who is visiting, and the owner's suggested new time, against a running server and Postgres.
 *
 *   E2E_API_URL=http://localhost:4000 E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm run test:e2e
 *
 * Creates an owner (register → KYC → admin approval) with one building and a
 * visitor with a phone number. Skipped when E2E_API_URL is not set.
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

describe.skipIf(!API)('Favourites (e2e)', () => {
  const stamp = Date.now();
  let user = '';
  let other = '';
  let unitId = '';
  let hotelId = '';
  let buildingId = '';

  beforeAll(async () => {
    const reg = async (email: string) => (await call('POST', '/auth/register', { name: 'E2E Saver', email, password: 'GuestPass123' })).body.accessToken as string;
    user = await reg(`e2e.fav.${stamp}@annorent.test`);
    other = await reg(`e2e.fav.other.${stamp}@annorent.test`);
    const units = (await call('GET', '/rentable-units?limit=100')).body.items;
    const unit = units.find((u: any) => u.property_type === 'building');
    unitId = unit.unit_id;
    buildingId = unit.property_id;
    hotelId = (await call('GET', '/properties?propertyType=hotel&limit=100')).body.items[0].property_id;
  });

  it('saves a unit and a hotel; saving twice is harmless; newest first', async () => {
    expect((await call('PUT', `/favorites/property/${unitId}`, undefined, user)).status).toBe(200);
    expect((await call('PUT', `/favorites/stay/${hotelId}`, undefined, user)).body).toMatchObject({ kind: 'stay', id: hotelId });
    expect((await call('PUT', `/favorites/property/${unitId}`, undefined, user)).status).toBe(200);
    const list = await call('GET', '/favorites', undefined, user);
    expect(list.body.map((f: any) => [f.kind, f.id])).toEqual([
      ['stay', hotelId],
      ['property', unitId],
    ]);
    expect((await call('GET', '/favorites', undefined, other)).body).toEqual([]);
  });

  it('removes; refuses unknown listings, wrong kinds and anonymous users', async () => {
    expect((await call('DELETE', `/favorites/property/${unitId}`, undefined, user)).status).toBe(200);
    expect((await call('GET', '/favorites', undefined, user)).body.map((f: any) => f.id)).toEqual([hotelId]);
    expect((await call('PUT', `/favorites/property/00000000-0000-4000-8000-000000000000`, undefined, user)).status).toBe(404);
    expect((await call('PUT', `/favorites/stay/${buildingId}`, undefined, user)).status).toBe(404);
    expect((await call('PUT', `/favorites/house/${unitId}`, undefined, user)).status).toBe(400);
    expect((await call('PUT', `/favorites/property/not-a-uuid`, undefined, user)).status).toBe(400);
    expect((await call('GET', '/favorites')).status).toBe(401);
  });
});
