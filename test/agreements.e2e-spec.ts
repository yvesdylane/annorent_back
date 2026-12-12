/**
 * Rental agreements (issue #67) against a running server and Postgres:
 * the owner proposes after a viewing, the tenant accepts or declines,
 * either side ends; a rented home leaves public listings.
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

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe.skipIf(!API)('Rental agreements (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let tenant = '';
  let tenantId = '';
  let other = '';
  let admin = '';
  let buildingId = '';
  let homeId = '';
  let roomId = '';
  let visitId = '';
  let agreementId = '';

  const listed = async () => ((await call('GET', '/rentable-units?limit=100')).body.items as any[]).some((u) => u.unit_id === homeId);
  const terms = { agreedAmount: 150000, billingInterval: 'monthly', startDate: '2031-01-01', terms: 'Two months deposit. One month notice.' };

  beforeAll(async () => {
    const email = `e2e.agr.owner.${stamp}@annorent.test`;
    owner = (await call('POST', '/auth/register', { name: 'E2E Landlord', email, password: 'GuestPass123' })).body.accessToken;
    const t = await call('POST', '/auth/register', { name: 'E2E Renter', email: `e2e.agr.tenant.${stamp}@annorent.test`, password: 'GuestPass123' });
    tenant = t.body.accessToken;
    tenantId = t.body.user.userId;
    other = (await call('POST', '/auth/register', { name: 'E2E Other', email: `e2e.agr.other.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
    buildingId = (await call('POST', '/properties', { propertyType: 'building', name: `Résidence leases ${stamp}`, city: 'Bamenda', town: 'Bamenda', area: 'Up Station' }, owner)).body.property_id;
    homeId = (await call('POST', '/rentable-units', { propertyId: buildingId, name: 'Flat L', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 150000, capacity: 3 }, owner)).body.unit_id;
    const hotelId = (await call('POST', '/properties', { propertyType: 'hotel', name: `Hôtel leases ${stamp}`, city: 'Bamenda', town: 'Bamenda', area: 'Commercial Avenue' }, owner)).body.property_id;
    roomId = (await call('POST', '/rentable-units', { propertyId: hotelId, name: 'Room L', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 20000, capacity: 2 }, owner)).body.unit_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM15', fullLegalName: 'E2E Landlord', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P15' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    owner = (await call('POST', '/auth/login', { email, password: 'GuestPass123' })).body.accessToken;
    const visit = await call('POST', '/property-visits', { propertyId: buildingId, unitId: homeId, scheduledTime: inDays(3) }, tenant);
    expect(visit.status).toBe(201);
    visitId = visit.body.visit_id;
  });

  it('the owner proposes to the visitor; only homes, one at a time', async () => {
    expect(await listed()).toBe(true);
    expect((await call('POST', '/agreements', { ...terms, visitId }, tenant)).status).toBe(403);
    expect((await call('POST', '/agreements', { ...terms, unitId: roomId, tenantId }, owner)).status).toBe(400);
    const r = await call('POST', '/agreements', { ...terms, visitId }, owner);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      status: 'proposed', my_side: 'owner', unit_id: homeId, tenant_id: tenantId, unit_name: 'Flat L', property_name: `Résidence leases ${stamp}`,
      tenant_name: 'E2E Renter', owner_name: 'E2E Landlord', billing_interval: 'monthly', terms: 'Two months deposit. One month notice.',
    });
    agreementId = r.body.agreement_id;
    expect((await call('POST', '/agreements', { ...terms, visitId }, owner)).status).toBe(409);
    const mine = ((await call('GET', '/agreements', undefined, tenant)).body as any[]).find((a) => a.agreement_id === agreementId);
    expect(mine.my_side).toBe('tenant');
    expect((await call('GET', `/agreements/${agreementId}`, undefined, other)).status).toBe(403);
  });

  it('the tenant accepts; the home is rented and leaves search', async () => {
    expect((await call('POST', `/agreements/${agreementId}/accept`, undefined, owner)).status).toBe(403);
    expect((await call('POST', `/agreements/${agreementId}/cancel`, undefined, tenant)).status).toBe(403);
    const r = await call('POST', `/agreements/${agreementId}/accept`, undefined, tenant);
    expect(r.body).toMatchObject({ status: 'active' });
    expect(r.body.accepted_at).toBeTruthy();
    expect(await listed()).toBe(false);
    const mine = ((await call('GET', '/rentable-units/mine?limit=100', undefined, owner)).body.items as any[]).find((u) => u.unit_id === homeId);
    expect(mine.rented).toBe(true);
    expect((await call('POST', '/property-visits', { propertyId: buildingId, unitId: homeId, scheduledTime: inDays(5) }, other)).status).toBe(409);
    expect((await call('POST', `/agreements/${agreementId}/cancel`, undefined, owner)).status).toBe(400);
  });

  it('either side ends it; the home is available again; proposals can be declined or withdrawn', async () => {
    const ended = await call('POST', `/agreements/${agreementId}/end`, undefined, tenant);
    expect(ended.body).toMatchObject({ status: 'ended', ended_by: 'tenant' });
    expect(await listed()).toBe(true);

    const second = await call('POST', '/agreements', { ...terms, startDate: '2032-01-01', visitId }, owner);
    expect(second.status).toBe(201);
    expect((await call('POST', `/agreements/${second.body.agreement_id}/decline`, undefined, tenant)).body).toMatchObject({ status: 'cancelled', cancelled_by: 'tenant' });
    const third = await call('POST', '/agreements', { ...terms, startDate: '2033-01-01', visitId }, owner);
    expect((await call('POST', `/agreements/${third.body.agreement_id}/cancel`, undefined, owner)).body).toMatchObject({ status: 'cancelled', cancelled_by: 'owner' });
  });
});
