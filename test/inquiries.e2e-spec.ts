/**
 * Inquiries: who is visiting, and the owner's suggested new time, against a running server and Postgres.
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

describe.skipIf(!API)('Inquiries (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let guest = '';
  let stranger = '';
  let propertyId = '';
  let unitId = '';

  async function register(name: string, email: string, phoneNumber: string | null = null) {
    const res = await call('POST', '/auth/register', { name, email, password: 'GuestPass123', phoneNumber });
    expect(res.status).toBe(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    owner = await register('E2E Inquiry Owner', `e2e.inq.owner.${stamp}@annorent.test`);
    const kyc = new FormData();
    for (const [k, v] of Object.entries({
      applicantType: 'individual',
      documentType: 'cni',
      documentNumber: 'CM4',
      fullLegalName: 'E2E Inquiry Owner',
      dateOfBirth: '1990-01-01',
      taxpayerIdNumber: 'P4',
    })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    expect(applied.status).toBe(201);
    const admin = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect((await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin.body.accessToken)).status).toBe(201);

    const building = await call('POST', '/properties', { propertyType: 'building', name: 'Résidence inquiries E2E', city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    propertyId = building.body.property_id;
    const unit = await call('POST', '/rentable-units', { propertyId, name: 'Flat 1', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 200000, capacity: 3 }, owner);
    unitId = unit.body.unit_id;
    // Listings wait for review (issue #55).
    expect((await call('POST', `/admin/moderation/property/${unitId}/approve`, undefined, admin.body.accessToken)).status).toBe(201);

    guest = await register('E2E Asker', `e2e.inq.guest.${stamp}@annorent.test`, `+2376${String(stamp).slice(-8)}`);
    stranger = await register('E2E Stranger', `e2e.inq.stranger.${stamp}@annorent.test`);
  });

  it('a guest asks about a unit; the owner sees it with the guest and the listing', async () => {
    const sent = await call('POST', '/inquiries', { unitId, message: '  Is the flat still available in January?  ', contactPhone: '+237 690 00 00 02' }, guest);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ status: 'new', message: 'Is the flat still available in January?', unit_name: 'Flat 1', property_name: 'Résidence inquiries E2E', owner_name: 'E2E Inquiry Owner', property_id: propertyId });
    expect(sent.body).not.toHaveProperty('owner_id');

    const inbox = await call('GET', '/inquiries/received', undefined, owner);
    expect(inbox.status).toBe(200);
    expect(inbox.body.find((i: any) => i.inquiry_id === sent.body.inquiry_id)).toMatchObject({ sender_name: 'E2E Asker', sender_email: `e2e.inq.guest.${stamp}@annorent.test`, sender_phone: '+237 690 00 00 02' });
    expect((await call('GET', '/inquiries/received', undefined, stranger)).body).toHaveLength(0);
  });

  it('only the owner replies, closes and reopens; the guest sees the reply', async () => {
    const [inq] = (await call('GET', '/inquiries', undefined, guest)).body;
    expect((await call('POST', `/inquiries/${inq.inquiry_id}/reply`, { message: 'Hello' }, stranger)).status).toBe(403);
    expect((await call('POST', `/inquiries/${inq.inquiry_id}/reply`, { message: 'Yes, from 5 January.' }, guest)).status).toBe(403);

    const replied = await call('POST', `/inquiries/${inq.inquiry_id}/reply`, { message: 'Yes, from 5 January.' }, owner);
    expect(replied.status).toBe(201);
    expect(replied.body).toMatchObject({ status: 'replied', reply: 'Yes, from 5 January.' });
    expect((await call('GET', '/inquiries', undefined, guest)).body[0]).toMatchObject({ status: 'replied', reply: 'Yes, from 5 January.' });

    expect((await call('POST', `/inquiries/${inq.inquiry_id}/close`, undefined, owner)).body.status).toBe('closed');
    expect((await call('POST', `/inquiries/${inq.inquiry_id}/reply`, { message: 'Again' }, owner)).status).toBe(400);
    expect((await call('POST', `/inquiries/${inq.inquiry_id}/reopen`, undefined, owner)).body.status).toBe('replied');
  });

  it('asks about a whole property; a new inquiry reopens as new', async () => {
    const sent = await call('POST', '/inquiries', { propertyId, message: 'Do you have parking for two cars?' }, guest);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ unit_id: null, status: 'new' });
    await call('POST', `/inquiries/${sent.body.inquiry_id}/close`, undefined, owner);
    expect((await call('POST', `/inquiries/${sent.body.inquiry_id}/reopen`, undefined, owner)).body.status).toBe('new');
  });

  it('refuses bad input, unknown listings, own listings and anonymous senders', async () => {
    expect((await call('POST', '/inquiries', { unitId, message: 'too short' }, guest)).status).toBe(400);
    expect((await call('POST', '/inquiries', { message: 'No listing given at all here.' }, guest)).status).toBe(400);
    expect((await call('POST', '/inquiries', { unitId: '00000000-0000-4000-8000-000000000000', message: 'Is this still available?' }, guest)).status).toBe(404);
    expect((await call('POST', '/inquiries', { unitId, message: 'Asking myself a question.' }, owner)).status).toBe(400);
    expect((await call('POST', '/inquiries', { unitId, message: 'Is this still available?' })).status).toBe(401);
    expect((await call('POST', '/inquiries/not-a-uuid/close', undefined, owner)).status).toBe(400);
  });
});
