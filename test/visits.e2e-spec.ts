/**
 * Property visits: who is visiting, and the owner's suggested new time, against a running server and Postgres.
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
const inDays = (days: number, hour = 9) => new Date(Date.UTC(2030, 5, 1 + days, hour)).toISOString();

describe.skipIf(!API)('Property visits (e2e)', () => {
  const stamp = Date.now();
  const phone = `+2376${String(stamp).slice(-8)}`;
  let owner = '';
  let visitor = '';
  let propertyId = '';

  async function register(name: string, email: string, phoneNumber: string | null = null) {
    const res = await call('POST', '/auth/register', { name, email, password: 'GuestPass123', phoneNumber });
    expect(res.status).toBe(201);
    return res.body.accessToken as string;
  }

  const visit = async () => {
    const res = await call('POST', '/property-visits', { propertyId, scheduledTime: inDays(10) }, visitor);
    expect(res.status).toBe(201);
    return res.body;
  };

  beforeAll(async () => {
    owner = await register('E2E Landlord', `e2e.landlord.${stamp}@annorent.test`);
    const kyc = new FormData();
    for (const [k, v] of Object.entries({
      applicantType: 'individual',
      documentType: 'cni',
      documentNumber: 'CM3',
      fullLegalName: 'E2E Landlord',
      dateOfBirth: '1990-01-01',
      taxpayerIdNumber: 'P3',
    })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    expect(applied.status).toBe(201);
    const admin = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect((await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin.body.accessToken)).status).toBe(201);

    const building = await call('POST', '/properties', { propertyType: 'building', name: 'Résidence visites E2E', city: 'Douala', town: 'Douala', area: 'Bonapriso' }, owner);
    expect(building.status).toBe(201);
    propertyId = building.body.property_id;

    visitor = await register('E2E Visitor', `e2e.visitor.${stamp}@annorent.test`, phone);
  });

  it("shows the owner the visitor's name and phone, in the list and in every action's answer", async () => {
    const created = await visit();
    expect(created).toMatchObject({ status: 'requested', visitor_name: 'E2E Visitor', visitor_phone: phone });

    const list = await call('GET', '/property-visits?limit=100', undefined, owner);
    expect(list.body.items.find((v: any) => v.visit_id === created.visit_id)).toMatchObject({ visitor_name: 'E2E Visitor', visitor_phone: phone });

    const confirmed = await call('POST', `/property-visits/${created.visit_id}/confirm`, undefined, owner);
    expect(confirmed.body).toMatchObject({ status: 'confirmed', visitor_name: 'E2E Visitor', visitor_phone: phone });
  });

  it('only the owner suggests a new time; it must be in the future; the visit can then be confirmed', async () => {
    const { visit_id } = await visit();
    expect((await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: inDays(12, 15) }, visitor)).status).toBe(403);
    expect((await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: '2020-01-01T09:00:00Z' }, owner)).status).toBe(400);
    expect((await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: 'soon' }, owner)).status).toBe(400);

    const moved = await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: inDays(12, 15) }, owner);
    expect(moved.status).toBe(201);
    expect(moved.body).toMatchObject({ status: 'rescheduled', visitor_name: 'E2E Visitor' });
    expect(new Date(moved.body.scheduled_time).toISOString()).toBe(inDays(12, 15));

    expect((await call('POST', `/property-visits/${visit_id}/confirm`, undefined, owner)).body.status).toBe('confirmed');
    expect((await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: inDays(13) }, owner)).body.status).toBe('rescheduled');
    expect((await call('POST', `/property-visits/${visit_id}/cancel`, undefined, visitor)).body.status).toBe('cancelled');
    expect((await call('POST', `/property-visits/${visit_id}/reschedule`, { scheduledTime: inDays(14) }, owner)).status).toBe(400);
  });

  it("keeps the visitor's note and contact phone; the contact phone wins over the account's", async () => {
    const res = await call(
      'POST',
      '/property-visits',
      { propertyId, scheduledTime: inDays(20), note: "  I'll come with my partner  ", contactPhone: '+237 690 00 00 01' },
      visitor,
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ note: "I'll come with my partner", visitor_phone: '+237 690 00 00 01', visitor_name: 'E2E Visitor' });
    const list = await call('GET', '/property-visits?limit=100', undefined, owner);
    expect(list.body.items.find((v: any) => v.visit_id === res.body.visit_id)).toMatchObject({ note: "I'll come with my partner", visitor_phone: '+237 690 00 00 01' });

    // Without a phone on the account or the visit, there is none to show.
    const noPhone = await register('E2E No Phone', `e2e.nophone.${stamp}@annorent.test`);
    const bare = await call('POST', '/property-visits', { propertyId, scheduledTime: inDays(21) }, noPhone);
    expect(bare.body).toMatchObject({ note: null, visitor_phone: null });
  });

  it('refuses a bad contact phone or an over-long note', async () => {
    expect((await call('POST', '/property-visits', { propertyId, scheduledTime: inDays(22), contactPhone: 'call me' }, visitor)).status).toBe(400);
    expect((await call('POST', '/property-visits', { propertyId, scheduledTime: inDays(22), note: 'x'.repeat(301) }, visitor)).status).toBe(400);
  });

  it('rejects a malformed visit id', async () => {
    expect((await call('POST', '/property-visits/not-a-uuid/reschedule', { scheduledTime: inDays(12) }, owner)).status).toBe(400);
    expect((await call('GET', '/property-visits/not-a-uuid', undefined, owner)).status).toBe(400);
  });
});
