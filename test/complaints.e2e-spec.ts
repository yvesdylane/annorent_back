/**
 * Complaints (issue #59) against a running server and Postgres: report a
 * listing, report the other party of a booking, admins handle reports.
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

describe.skipIf(!API)('Complaints (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let ownerId = '';
  let guest = '';
  let guestId = '';
  let stranger = '';
  let admin = '';
  let homeId = '';
  let hotelId = '';
  let bookingId = '';
  let listingReport = '';
  let userReport = '';

  beforeAll(async () => {
    const o = await call('POST', '/auth/register', { name: 'E2E Reported Owner', email: `e2e.cmp.owner.${stamp}@annorent.test`, password: 'GuestPass123' });
    owner = o.body.accessToken;
    ownerId = o.body.user.userId;
    const g = await call('POST', '/auth/register', { name: 'E2E Reporting Guest', email: `e2e.cmp.guest.${stamp}@annorent.test`, password: 'GuestPass123' });
    guest = g.body.accessToken;
    guestId = g.body.user.userId;
    stranger = (await call('POST', '/auth/register', { name: 'E2E Stranger', email: `e2e.cmp.x.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;

    const building = await call('POST', '/properties', { propertyType: 'building', name: `Résidence reports ${stamp}`, city: 'Douala', town: 'Douala', area: 'Akwa' }, owner);
    homeId = (await call('POST', '/rentable-units', { propertyId: building.body.property_id, name: 'Flat R', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 120000, capacity: 2 }, owner)).body.unit_id;
    hotelId = (await call('POST', '/properties', { propertyType: 'hotel', name: `Hôtel reports ${stamp}`, city: 'Kribi', town: 'Kribi', area: 'Ngoyè' }, owner)).body.property_id;
    const roomId = (await call('POST', '/rentable-units', { propertyId: hotelId, name: 'Room R', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 30000, capacity: 2 }, owner)).body.unit_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM11', fullLegalName: 'E2E Reported Owner', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P11' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/stay/${hotelId}/approve`, undefined, admin);
    owner = (await call('POST', '/auth/login', { email: `e2e.cmp.owner.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    const booking = await call('POST', '/bookings', { unitId: roomId, bookingType: 'reservation', startTime: '2031-04-01T13:00:00Z', endTime: '2031-04-03T10:00:00Z' }, guest);
    expect(booking.status).toBe(201);
    bookingId = booking.body.booking_id ?? booking.body.bookingId;
  });

  it('a signed-in person reports a listing, once', async () => {
    const body = { listingKind: 'property', listingId: homeId, category: 'listing_accuracy', message: 'The photos show a different flat from the one I visited.' };
    expect((await call('POST', '/complaints', body)).status).toBe(401);
    expect((await call('POST', '/complaints', { ...body, message: 'Too short' }, guest)).status).toBe(400);
    expect((await call('POST', '/complaints', { ...body, category: 'spam' }, guest)).status).toBe(400);
    expect((await call('POST', '/complaints', body, owner)).status).toBe(400);
    const r = await call('POST', '/complaints', body, guest);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ target_kind: 'listing', status: 'open', reporter_name: 'E2E Reporting Guest', against_id: ownerId, listing_title: `Flat R · Résidence reports ${stamp}` });
    listingReport = r.body.complaint_id;
    expect((await call('POST', '/complaints', body, guest)).status).toBe(409);
    const hotel = await call('POST', '/complaints', { listingKind: 'stay', listingId: hotelId, category: 'safety', message: 'The fire exit on the first floor is locked at night.' }, stranger);
    expect(hotel.status).toBe(201);
    expect(hotel.body.listing_title).toBe(`Hôtel reports ${stamp}`);
    expect((await call('POST', '/complaints', { listingKind: 'stay', listingId: homeId, category: 'other', message: 'This is the wrong kind of listing id.' }, stranger)).status).toBe(404);
  });

  it('only the two parties of a booking can report each other', async () => {
    const body = { userId: guestId, bookingId, category: 'conduct', message: 'The guest left the room damaged and refused to pay for it.' };
    expect((await call('POST', '/complaints', body, stranger)).status).toBe(403);
    expect((await call('POST', '/complaints', { userId: guestId, category: 'conduct', message: body.message }, owner)).status).toBe(400);
    const r = await call('POST', '/complaints', body, owner);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ target_kind: 'user', against_name: 'E2E Reporting Guest', reporter_name: 'E2E Reported Owner', booking_id: bookingId });
    userReport = r.body.complaint_id;
    // Without userId: the other party of the booking (the owner, for the guest).
    const byGuest = await call('POST', '/complaints', { bookingId, category: 'payment_dispute', message: 'The host asked me to pay again in cash at arrival.' }, guest);
    expect(byGuest.status).toBe(201);
    expect(byGuest.body).toMatchObject({ target_kind: 'user', against_id: ownerId });
    expect((await call('POST', '/complaints', { userId: guestId, bookingId, category: 'conduct', message: 'Reporting myself should never be possible.' }, guest)).status).toBe(403);
    expect((await call('POST', '/complaints', { bookingId, category: 'conduct', message: 'A stranger to this booking cannot report.' }, stranger)).status).toBe(403);
  });

  it('admins handle reports; the reporter sees the outcome', async () => {
    expect((await call('GET', '/admin/complaints', undefined, guest)).status).toBe(403);
    const all = (await call('GET', '/admin/complaints', undefined, admin)).body as any[];
    expect(all.map((c) => c.complaint_id)).toEqual(expect.arrayContaining([listingReport, userReport]));
    expect((await call('GET', '/admin/complaints?status=nope', undefined, admin)).status).toBe(400);
    expect((await call('PATCH', `/admin/complaints/${listingReport}`, { status: 'investigating' }, admin)).body.status).toBe('investigating');
    const done = await call('PATCH', `/admin/complaints/${listingReport}`, { status: 'resolved', note: 'We asked the owner to replace the photos.' }, admin);
    expect(done.body).toMatchObject({ status: 'resolved', resolution_note: 'We asked the owner to replace the photos.' });
    expect(done.body.resolved_at).toBeTruthy();
    expect(((await call('GET', '/admin/complaints?status=resolved', undefined, admin)).body as any[]).some((c) => c.complaint_id === listingReport)).toBe(true);
    const mine = (await call('GET', '/complaints/mine', undefined, guest)).body as any[];
    expect(mine.find((c) => c.complaint_id === listingReport)).toMatchObject({ status: 'resolved', resolution_note: 'We asked the owner to replace the photos.' });
    // Once resolved, the same listing can be reported again.
    expect((await call('POST', '/complaints', { listingKind: 'property', listingId: homeId, category: 'other', message: 'The photos were never replaced after all.' }, guest)).status).toBe(201);
  });
});
