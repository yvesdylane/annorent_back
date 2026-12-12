/**
 * Hotel check-in/out times and house rules (issue #65) against a running server and Postgres.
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

describe.skipIf(!API)('Hotel policies (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let admin = '';
  let hotelId = '';
  let buildingId = '';

  beforeAll(async () => {
    const email = `e2e.pol.owner.${stamp}@annorent.test`;
    owner = (await call('POST', '/auth/register', { name: 'E2E Hotelier', email, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
    hotelId = (await call('POST', '/properties', { propertyType: 'hotel', name: `Hôtel policies ${stamp}`, city: 'Limbe', town: 'Limbe', area: 'Down Beach' }, owner)).body.property_id;
    await call('POST', '/rentable-units', { propertyId: hotelId, name: 'Room P', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 25000, capacity: 2 }, owner);
    buildingId = (await call('POST', '/properties', { propertyType: 'building', name: `Résidence policies ${stamp}`, city: 'Limbe', town: 'Limbe', area: 'Mile 4' }, owner)).body.property_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM13', fullLegalName: 'E2E Hotelier', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P13' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/stay/${hotelId}/approve`, undefined, admin);
    owner = (await call('POST', '/auth/login', { email, password: 'GuestPass123' })).body.accessToken;
  });

  it('times are saved and shown without another review', async () => {
    const r = await call('PATCH', `/properties/${hotelId}`, { checkInFrom: '14:00', checkOutBy: '11:30' }, owner);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ check_in_from: '14:00', check_out_by: '11:30', house_rules: [], review_status: 'approved' });
    expect((await call('GET', `/properties/${hotelId}`)).body).toMatchObject({ check_in_from: '14:00', check_out_by: '11:30' });
    expect((await call('PATCH', `/properties/${hotelId}`, { checkInFrom: '25:00' }, owner)).status).toBe(400);
    expect((await call('PATCH', `/properties/${hotelId}`, { checkOutBy: '' }, owner)).body.check_out_by).toBeNull();
  });

  it('house rules are content: they go back to review', async () => {
    expect((await call('PATCH', `/properties/${hotelId}`, { houseRules: ['No'] }, owner)).status).toBe(400);
    expect((await call('PATCH', `/properties/${hotelId}`, { houseRules: Array.from({ length: 13 }, (_, i) => `Rule number ${i}`) }, owner)).status).toBe(400);
    const r = await call('PATCH', `/properties/${hotelId}`, { houseRules: ['  No smoking in rooms ', 'Quiet hours from 22:00'] }, owner);
    expect(r.body).toMatchObject({ house_rules: ['No smoking in rooms', 'Quiet hours from 22:00'], review_status: 'pending_review' });
    expect((await call('GET', `/properties/${hotelId}`)).status).toBe(404);
  });

  it('buildings have no check-in times or house rules', async () => {
    expect((await call('PATCH', `/properties/${buildingId}`, { checkInFrom: '14:00' }, owner)).status).toBe(400);
  });
});
