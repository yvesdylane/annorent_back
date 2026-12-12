/**
 * Account settings: who is visiting, and the owner's suggested new time, against a running server and Postgres.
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

describe.skipIf(!API)('Account settings (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let tenant = '';
  const ownerEmail = `e2e.acct.owner.${stamp}@annorent.test`;
  const tenantPhone = `+2376${String(stamp).slice(-8)}`;

  beforeAll(async () => {
    const reg = async (name: string, email: string, phoneNumber: string | null = null) =>
      (await call('POST', '/auth/register', { name, email, password: 'GuestPass123', phoneNumber })).body.accessToken as string;
    owner = await reg('E2E Account Owner', ownerEmail);
    tenant = await reg('E2E Account Tenant', `e2e.acct.tenant.${stamp}@annorent.test`, tenantPhone);
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM5', fullLegalName: 'E2E Account Owner', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P5' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    const admin = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin.body.accessToken);
  });

  it('reads and updates the profile; a used email or phone is a 409', async () => {
    expect((await call('GET', '/account/profile', undefined, owner)).body).toEqual({ name: 'E2E Account Owner', email: ownerEmail, phoneNumber: null, city: null });
    const updated = await call('PATCH', '/account/profile', { name: ' Ngo Ewane ', phoneNumber: '+237 690 12 34 56', city: 'douala' }, owner);
    expect(updated.body).toEqual({ name: 'Ngo Ewane', email: ownerEmail, phoneNumber: '+237 690 12 34 56', city: 'douala' });
    expect((await call('GET', '/auth/me', undefined, owner)).body).toMatchObject({ name: 'Ngo Ewane' });

    const phoneTaken = await call('PATCH', '/account/profile', { phoneNumber: tenantPhone }, owner);
    expect(phoneTaken.status).toBe(409);
    expect(phoneTaken.body.message).toMatch(/phone/);
    expect((await call('PATCH', '/account/profile', { email: `e2e.acct.tenant.${stamp}@annorent.test` }, owner)).status).toBe(409);
    expect((await call('PATCH', '/account/profile', { phoneNumber: '' }, owner)).body.phoneNumber).toBeNull();
    expect((await call('PATCH', '/account/profile', { email: 'not-an-email' }, owner)).status).toBe(400);
  });

  it("updates the owner's business details; the name shows on their listings", async () => {
    const before = await call('GET', '/account/business', undefined, owner);
    expect(before.status).toBe(200);
    const updated = await call(
      'PATCH',
      '/account/business',
      { businessName: 'Ewane Homes', contactEmail: 'hello@ewane.example.com', contactPhone: '+237 690 12 34 56', whatsapp: '', city: 'douala', about: 'Residential lettings in Douala.' },
      owner,
    );
    expect(updated.body).toEqual({ businessName: 'Ewane Homes', contactEmail: 'hello@ewane.example.com', contactPhone: '+237 690 12 34 56', whatsapp: null, city: 'douala', about: 'Residential lettings in Douala.' });
    const property = await call('POST', '/properties', { propertyType: 'building', name: 'Ewane E2E building', city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    expect((await call('GET', `/properties/${property.body.property_id}`)).body.business_name).toBe('Ewane Homes');
    expect((await call('GET', '/account/business', undefined, tenant)).status).toBe(404);
  });

  it('keeps notification preferences, with defaults', async () => {
    expect((await call('GET', '/account/notifications', undefined, tenant)).body).toEqual({ newMessages: true, bookingUpdates: true, savedSearchAlerts: false, productNews: false });
    expect((await call('PATCH', '/account/notifications', { unknown: true }, tenant)).status).toBe(400);
    const updated = await call('PATCH', '/account/notifications', { newMessages: false, productNews: true }, tenant);
    expect(updated.body).toEqual({ newMessages: false, bookingUpdates: true, savedSearchAlerts: false, productNews: true });
    expect((await call('PATCH', '/account/notifications', { newMessages: 'yes' }, tenant)).status).toBe(400);
    expect((await call('GET', '/account/profile')).status).toBe(401);
  });
});
