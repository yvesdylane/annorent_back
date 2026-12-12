
/**
 * Listings API against a running server and a real Postgres + PostGIS.
 *
 *   E2E_API_URL=http://localhost:4000 E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm run test:e2e
 *
 * Creates its own owner (register → KYC → admin approval), a property and a
 * unit, then checks what the public and the owner can see. Skipped when
 * E2E_API_URL is not set.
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
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

function png(): Blob {
  // 1×1 PNG
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  return new Blob([bytes], { type: 'image/png' });
}

describe.skipIf(!API)('Listings API (e2e)', () => {
  // Test files run in parallel and also name things with Date.now(): keep this marker unique to this file.
  const stamp = `${Date.now()}-listings`;
  const city = `Testville${stamp}`;
  let owner = '';
  let propertyId = '';
  let unitId = '';

  let adminToken = '';
  /** Listings wait for review (issue #55). */
  const approveHome = async (id: string) => expect((await call('POST', `/admin/moderation/property/${id}/approve`, undefined, adminToken)).status).toBe(201);

  beforeAll(async () => {
    const reg = await call('POST', '/auth/register', {
      name: 'E2E Owner',
      email: `e2e.${stamp}@annorent.test`,
      password: 'OwnerPass123',
    });
    expect(reg.status).toBe(201);
    owner = reg.body.accessToken;

    const kyc = new FormData();
    for (const [k, v] of Object.entries({
      applicantType: 'individual',
      documentType: 'cni',
      documentNumber: 'CM1',
      fullLegalName: 'E2E Owner',
      dateOfBirth: '1990-01-01',
      taxpayerIdNumber: 'P1',
    })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    expect(applied.status).toBe(201);

    const admin = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect(admin.status).toBe(201);
    adminToken = admin.body.accessToken;
    const approved = await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin.body.accessToken);
    expect(approved.status).toBe(201);
  });

  it('creates a property without coordinates (was a 500)', async () => {
    const res = await call(
      'POST',
      '/properties',
      { propertyType: 'building', name: `Résidence ${stamp}`, city, town: 'Douala I', area: 'Bonapriso', street: 'Rue 1', hasWifi: true },
      owner,
    );
    expect(res.status).toBe(201);
    propertyId = res.body.property_id;
    expect(res.body.street).toBe('Rue 1');
    expect(res.body.lat).toBeNull();
  });

  it('owner sets coordinates; owner view has them, public view never does', async () => {
    const patched = await call('PATCH', `/properties/${propertyId}`, { lat: 4.03, lng: 9.69, description: 'Bright' }, owner);
    expect(patched.status).toBe(200);
    expect(patched.body.lat).toBeCloseTo(4.03);
    expect(patched.body.lng).toBeCloseTo(9.69);

    const pub = await call('GET', `/properties/${propertyId}`);
    expect(pub.status).toBe(200);
    for (const hidden of ['gps', 'street', 'lat', 'lng']) expect(pub.body).not.toHaveProperty(hidden);
    expect(pub.body.description).toBe('Bright');

    const list = await call('GET', `/properties?city=${city}`);
    for (const row of list.body.items) for (const hidden of ['gps', 'street', 'lat', 'lng']) expect(row).not.toHaveProperty(hidden);
  });

  it('lists summaries: unit count, cheapest price, cover photo', async () => {
    const unit = await call(
      'POST',
      '/rentable-units',
      { propertyId, name: 'Studio A', unitType: 'studio', pricingModel: 'monthly', priceAmount: 150000, capacity: 2 },
      owner,
    );
    expect(unit.status).toBe(201);
    unitId = unit.body.unit_id;
    const studioB = await call('POST', '/rentable-units', { propertyId, name: 'Studio B', unitType: 'studio', pricingModel: 'monthly', priceAmount: 120000, capacity: 2 }, owner);
    await approveHome(unitId);
    await approveHome(studioB.body.unit_id);

    const photo = new FormData();
    photo.set('file', png(), 'cover.png');
    const media = await call('POST', `/media/upload?propertyId=${propertyId}`, photo, owner);
    expect(media.status).toBe(201);

    const list = await call('GET', `/properties?city=${city.toLowerCase()}`);
    expect(list.status).toBe(200);
    expect(list.body.totalItems).toBe(1);
    const row = list.body.items[0];
    expect(row.unit_count).toBe(2);
    expect(Number(row.min_price)).toBe(120000);
    expect(row.min_price_model).toBe('monthly');
    expect(row.cover_media_id).toBe(media.body.media_id);
  });

  it('filters properties by type and free text', async () => {
    expect((await call('GET', `/properties?city=${city}&propertyType=hotel`)).body.totalItems).toBe(0);
    expect((await call('GET', `/properties?q=${stamp}`)).body.totalItems).toBe(1);
    expect((await call('GET', `/properties?q=no-such-place-${stamp}`)).body.totalItems).toBe(0);
    expect((await call('GET', '/properties?propertyType=castle')).status).toBe(400);
    const cities = await call('GET', '/properties/cities');
    expect(cities.body.map((c: string) => c.toLowerCase())).toContain(city.toLowerCase());
  });

  it('filters units (every filter used to be a 400)', async () => {
    const res = await call('GET', `/rentable-units?unitType=studio&pricingModel=monthly&maxPrice=130000&city=${city}`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((u: any) => u.name)).toEqual(['Studio B']);
    expect(res.body.items[0].city).toBe(city);
    expect(res.body.items[0].cover_media_id).toBeTruthy();
    expect((await call('GET', `/rentable-units?propertyId=${propertyId}`)).body.totalItems).toBe(2);
    expect((await call('GET', '/rentable-units?unitType=castle')).status).toBe(400);
  });

  it('a public unit hides the owner id; bad ids are 400, not 500', async () => {
    const unit = await call('GET', `/rentable-units/${unitId}`);
    expect(unit.status).toBe(200);
    expect(unit.body).not.toHaveProperty('owner_id');
    expect((await call('GET', '/rentable-units/not-a-uuid')).status).toBe(400);
    expect((await call('GET', '/properties/not-a-uuid')).status).toBe(400);
  });

  it('a unit keeps its description and beds, publicly and for the owner', async () => {
    const created = await call(
      'POST',
      '/rentable-units',
      { propertyId, name: 'Room 3', unitType: 'room', pricingModel: 'nightly', priceAmount: 30000, capacity: 2, description: '  Garden view, quiet.  ', beds: '1 queen bed' },
      owner,
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ description: 'Garden view, quiet.', beds: '1 queen bed' });

    const edited = await call('PUT', `/rentable-units/${created.body.unit_id}`, { beds: '2 single beds' }, owner);
    expect(edited.body).toMatchObject({ description: 'Garden view, quiet.', beds: '2 single beds' });
    await approveHome(created.body.unit_id);

    const pub = await call('GET', `/rentable-units/${created.body.unit_id}`);
    expect(pub.body).toMatchObject({ description: 'Garden view, quiet.', beds: '2 single beds' });
    const mine = await call('GET', '/rentable-units/mine?limit=100', undefined, owner);
    expect(mine.body.items.find((u: any) => u.unit_id === created.body.unit_id)).toMatchObject({ beds: '2 single beds' });

    expect((await call('PUT', `/rentable-units/${created.body.unit_id}`, { beds: 'x'.repeat(101) }, owner)).status).toBe(400);
    expect((await call('DELETE', `/rentable-units/${created.body.unit_id}`, undefined, owner)).status).toBeLessThan(300);
  });

  it('a unit keeps furnished and available-from (as a calendar day)', async () => {
    const created = await call(
      'POST',
      '/rentable-units',
      { propertyId, name: 'Flat F', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 150000, capacity: 2, furnished: true, availableFrom: '2027-02-01' },
      owner,
    );
    expect(created.body).toMatchObject({ furnished: true, available_from: '2027-02-01' });
    await approveHome(created.body.unit_id);
    expect((await call('GET', `/rentable-units/${created.body.unit_id}`)).body).toMatchObject({ furnished: true, available_from: '2027-02-01' });
    const cleared = await call('PUT', `/rentable-units/${created.body.unit_id}`, { furnished: false, availableFrom: null }, owner);
    expect(cleared.body).toMatchObject({ furnished: false, available_from: null });
    const plain = await call('POST', '/rentable-units', { propertyId, name: 'Flat G', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 150000, capacity: 2 }, owner);
    expect(plain.body).toMatchObject({ furnished: false, available_from: null });
    expect((await call('PUT', `/rentable-units/${created.body.unit_id}`, { availableFrom: 'soon' }, owner)).status).toBe(400);
  });

  it('only the owner can edit; archiving hides the property and its units', async () => {
    const stranger = await call('POST', '/auth/register', { name: 'X', email: `x.${stamp}@annorent.test`, password: 'OwnerPass123' });
    expect((await call('PATCH', `/properties/${propertyId}`, { name: 'Hijack' }, stranger.body.accessToken)).status).toBe(403);

    expect((await call('DELETE', `/properties/${propertyId}`, undefined, owner)).status).toBe(200);
    expect((await call('GET', `/properties/${propertyId}`)).status).toBe(404);
    expect((await call('GET', `/properties?city=${city}`)).body.totalItems).toBe(0);
    // The property is gone, so listing its units is a 404 and its units leave public search.
    expect((await call('GET', `/rentable-units?propertyId=${propertyId}`)).status).toBe(404);
    expect((await call('GET', `/rentable-units?city=${city}`)).body.totalItems).toBe(0);
  });
});

