/**
 * Listing moderation: who is visiting, and the owner's suggested new time, against a running server and Postgres.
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

describe.skipIf(!API)('Listing moderation (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let guest = '';
  let admin = '';
  let buildingId = '';
  let homeId = '';
  let hotelId = '';
  let roomId = '';

  const publicUnitIds = async () => ((await call('GET', '/rentable-units?limit=100')).body.items as any[]).map((u) => u.unit_id);
  const mine = async () => ((await call('GET', '/rentable-units/mine?limit=100', undefined, owner)).body.items as any[]).find((u) => u.unit_id === homeId);

  beforeAll(async () => {
    owner = (await call('POST', '/auth/register', { name: 'E2E Lister', email: `e2e.mod.owner.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    guest = (await call('POST', '/auth/register', { name: 'E2E Browser', email: `e2e.mod.guest.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
  });

  it('an unverified owner can list; nothing is visible to others', async () => {
    const building = await call('POST', '/properties', { propertyType: 'building', name: `Résidence moderation ${stamp}`, city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    expect(building.status).toBe(201);
    buildingId = building.body.property_id;
    expect(building.body).toMatchObject({ owner_verification: 'pending', visible: false });
    const home = await call('POST', '/rentable-units', { propertyId: buildingId, name: 'Flat M', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 180000, capacity: 2 }, owner);
    expect(home.status).toBe(201);
    homeId = home.body.unit_id;
    expect(home.body.review_status).toBe('pending_review');
    const hotel = await call('POST', '/properties', { propertyType: 'hotel', name: `Hôtel moderation ${stamp}`, city: 'Kribi', town: 'Kribi', area: 'Ngoyè' }, owner);
    hotelId = hotel.body.property_id;
    expect(hotel.body.review_status).toBe('pending_review');
    roomId = (await call('POST', '/rentable-units', { propertyId: hotelId, name: 'Room 1', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 40000, capacity: 2 }, owner)).body.unit_id;

    expect(await publicUnitIds()).not.toContain(homeId);
    expect((await call('GET', `/rentable-units/${homeId}`)).status).toBe(404);
    expect((await call('GET', `/properties/${buildingId}`)).status).toBe(404);
    expect((await call('POST', '/bookings', { unitId: roomId, bookingType: 'reservation', startTime: '2030-03-01T13:00:00Z', endTime: '2030-03-02T10:00:00Z' }, guest)).status).toBe(404);
    expect((await call('POST', '/inquiries', { unitId: homeId, message: 'Is this flat still available?' }, guest)).status).toBe(404);
    expect((await call('PUT', `/favorites/property/${homeId}`, undefined, guest)).status).toBe(404);
    expect(await mine()).toMatchObject({ review_status: 'pending_review', owner_verification: 'pending', visible: false });
  });

  it('admins see the queue with flags; only admins decide', async () => {
    const queue = (await call('GET', '/admin/moderation', undefined, admin)).body as any[];
    expect(queue.find((i) => i.id === homeId)).toMatchObject({ kind: 'property', review_status: 'pending_review', submitted_by: 'E2E Lister', flags: ['No photos', 'Owner not verified yet'] });
    expect(queue.find((i) => i.id === hotelId)).toMatchObject({ kind: 'stay', flags: ['No photos', 'Owner not verified yet'] });
    expect((await call('GET', '/admin/moderation', undefined, guest)).status).toBe(403);
    expect((await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, owner)).status).toBe(403);
    expect((await call('GET', '/admin/moderation?status=nope', undefined, admin)).status).toBe(400);
    expect((await call('POST', `/admin/moderation/stay/${homeId}/approve`, undefined, admin)).status).toBe(404);
  });

  it('visible only once approved AND the owner is verified', async () => {
    expect((await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin)).body).toMatchObject({ review_status: 'approved' });
    expect(await publicUnitIds()).not.toContain(homeId); // owner still unverified

    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM7', fullLegalName: 'E2E Lister', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P7' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    expect((await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin)).status).toBe(201);

    expect(await publicUnitIds()).toContain(homeId);
    expect(await publicUnitIds()).not.toContain(roomId); // hotel still waits for review
    await call('POST', `/admin/moderation/stay/${hotelId}/approve`, undefined, admin);
    expect(await publicUnitIds()).toContain(roomId);
    expect(await mine()).toMatchObject({ visible: true });
  });

  it('changes requested reach the owner; content edits go back to review, other edits do not', async () => {
    expect((await call('POST', `/admin/moderation/property/${homeId}/request-changes`, { note: 'short' }, admin)).status).toBe(400);
    await call('POST', `/admin/moderation/property/${homeId}/request-changes`, { note: 'Add photos of the kitchen and the bathroom.' }, admin);
    expect(await mine()).toMatchObject({ review_status: 'changes_requested', review_note: 'Add photos of the kitchen and the bathroom.', visible: false });
    expect(await publicUnitIds()).not.toContain(homeId);

    await call('PUT', `/rentable-units/${homeId}`, { priceAmount: 175000 }, owner);
    expect(await mine()).toMatchObject({ review_status: 'pending_review', review_note: null });
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    await call('PUT', `/rentable-units/${homeId}`, { status: 'maintenance', furnished: true }, owner);
    expect(await mine()).toMatchObject({ review_status: 'approved' });
    await call('PUT', `/rentable-units/${homeId}`, { status: 'available' }, owner);

    // Editing the building's details sends its homes back to review; a hotel goes back as a whole.
    await call('PATCH', `/properties/${buildingId}`, { description: 'Quiet street, close to schools.' }, owner);
    expect(await mine()).toMatchObject({ review_status: 'pending_review' });
    await call('PATCH', `/properties/${hotelId}`, { description: 'Right on the beach.' }, owner);
    expect(await publicUnitIds()).not.toContain(roomId);
  });

  it('rejects with a reason', async () => {
    const rejected = await call('POST', `/admin/moderation/property/${homeId}/reject`, { note: 'This listing duplicates another one.' }, admin);
    expect(rejected.body).toMatchObject({ review_status: 'rejected', review_note: 'This listing duplicates another one.' });
    const rejectedQueue = (await call('GET', '/admin/moderation?status=rejected', undefined, admin)).body as any[];
    expect(rejectedQueue.map((i) => i.id)).toContain(homeId);
  });
});
