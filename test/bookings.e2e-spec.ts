/**
 * Booking requests and the host's answer, against a running server and Postgres.
 *
 *   E2E_API_URL=http://localhost:4000 E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm run test:e2e
 *
 * Creates an owner (register → KYC → admin approval) with one hotel room, and
 * two guests. Skipped when E2E_API_URL is not set.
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
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  return new Blob([bytes], { type: 'image/png' });
}

const night = (days: number, hour: number) => {
  const d = new Date(Date.UTC(2030, 0, 1 + days, hour));
  return d.toISOString();
};

describe.skipIf(!API)('Bookings: requests and host decisions (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let guest = '';
  let otherGuest = '';
  let unitId = '';

  async function register(name: string, email: string) {
    const res = await call('POST', '/auth/register', { name, email, password: 'GuestPass123' });
    expect(res.status).toBe(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    owner = await register('E2E Host', `e2e.host.${stamp}@annorent.test`);
    const kyc = new FormData();
    for (const [k, v] of Object.entries({
      applicantType: 'individual',
      documentType: 'cni',
      documentNumber: 'CM2',
      fullLegalName: 'E2E Host',
      dateOfBirth: '1990-01-01',
      taxpayerIdNumber: 'P2',
    })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    expect(applied.status).toBe(201);
    const admin = await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect((await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin.body.accessToken)).status).toBe(201);

    const hotel = await call('POST', '/properties', { propertyType: 'hotel', name: `Hôtel E2E ${stamp}`, city: 'Kribi', town: 'Kribi', area: 'Ngoyè' }, owner);
    expect(hotel.status).toBe(201);
    // Listings wait for review (issue #55): the hotel is approved as a whole.
    expect((await call('POST', `/admin/moderation/stay/${hotel.body.property_id}/approve`, undefined, admin.body.accessToken)).status).toBe(201);
    const room = await call(
      'POST',
      '/rentable-units',
      { propertyId: hotel.body.property_id, name: 'Sea-view double', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 45000, capacity: 2 },
      owner,
    );
    expect(room.status).toBe(201);
    unitId = room.body.unit_id;

    guest = await register('E2E Guest', `e2e.guest.${stamp}@annorent.test`);
    otherGuest = await register('E2E Other', `e2e.other.${stamp}@annorent.test`);
  });

  it('holds a request for the host instead of 30 minutes', async () => {
    const res = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(0, 13), endTime: night(3, 10) }, guest);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    const holdHours = (new Date(res.body.expires_at).getTime() - Date.now()) / 3_600_000;
    expect(holdHours).toBeGreaterThan(24);
  });

  it('shows the host the request with the guest and the room', async () => {
    const res = await call('GET', '/bookings/received', undefined, owner);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ unit_id: unitId, status: 'pending', unit_name: 'Sea-view double', guest_name: 'E2E Guest', guest_email: `e2e.guest.${stamp}@annorent.test`, property_type: 'hotel' });
    expect((await call('GET', '/bookings/received', undefined, guest)).body).toHaveLength(0);
  });

  it('only the host can confirm; confirming makes it active and blocks the dates', async () => {
    const [request] = (await call('GET', '/bookings/received', undefined, owner)).body;
    expect((await call('POST', `/bookings/${request.booking_id}/confirm`, undefined, guest)).status).toBe(403);

    const confirmed = await call('POST', `/bookings/${request.booking_id}/confirm`, undefined, owner);
    expect(confirmed.status).toBe(201);
    expect(confirmed.body).toMatchObject({ status: 'active', expires_at: null });
    expect(confirmed.body.decided_at).toBeTruthy();

    const mine = await call('GET', '/bookings', undefined, guest);
    expect(mine.body[0]).toMatchObject({ booking_id: request.booking_id, status: 'active' });

    const clash = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(1, 13), endTime: night(2, 10) }, otherGuest);
    expect(clash.status).toBe(400);
    expect((await call('POST', `/bookings/${request.booking_id}/confirm`, undefined, owner)).status).toBe(400);
  });

  it('the host can decline a request; it can then be neither confirmed nor cancelled', async () => {
    const req = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(10, 13), endTime: night(12, 10) }, otherGuest);
    expect(req.status).toBe(201);
    const declined = await call('POST', `/bookings/${req.body.booking_id}/decline`, undefined, owner);
    expect(declined.status).toBe(201);
    expect(declined.body.status).toBe('declined');
    expect((await call('POST', `/bookings/${req.body.booking_id}/confirm`, undefined, owner)).status).toBe(400);
    expect((await call('POST', `/bookings/${req.body.booking_id}/cancel`, undefined, otherGuest)).status).toBe(400);

    const again = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(10, 13), endTime: night(12, 10) }, otherGuest);
    expect(again.status).toBe(201);
  });

  it('a paused unit is hidden from public lists and cannot be booked, but stays visible to its owner', async () => {
    const room = await call('GET', `/rentable-units/${unitId}`);
    const paused = await call(
      'POST',
      '/rentable-units',
      { propertyId: room.body.property_id, name: 'Paused suite', unitType: 'hotel_room', pricingModel: 'nightly', priceAmount: 90000, capacity: 2 },
      owner,
    );
    expect(paused.status).toBe(201);
    const pausedId = paused.body.unit_id;
    expect((await call('PUT', `/rentable-units/${pausedId}`, { status: 'maintenance' }, owner)).status).toBe(200);

    const ids = async (url: string, token?: string) => ((await call('GET', url, undefined, token)).body.items as any[]).map((u) => u.unit_id);
    expect(await ids(`/rentable-units?propertyId=${room.body.property_id}`)).toEqual([unitId]);
    expect(await ids('/rentable-units?limit=100')).not.toContain(pausedId);
    expect(await ids('/rentable-units/mine?limit=100', owner)).toContain(pausedId);
    expect((await call('GET', `/rentable-units/${pausedId}`)).status).toBe(200);

    const booking = await call('POST', '/bookings', { unitId: pausedId, bookingType: 'reservation', startTime: night(40, 13), endTime: night(41, 10) }, guest);
    expect(booking.status).toBe(409);
    expect(booking.body.message).toBe('This unit is not available for booking');

    expect((await call('PUT', `/rentable-units/${pausedId}`, { status: 'available' }, owner)).status).toBe(200);
    expect(await ids(`/rentable-units?propertyId=${room.body.property_id}`)).toContain(pausedId);
  });

  it('the host checks a guest in and out; a confirmed booking can be cancelled by the host', async () => {
    const soon = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    // A stay starting in 2 hours: check-in is allowed.
    const now = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: soon(2), endTime: soon(26) }, otherGuest);
    expect(now.status).toBe(201);
    expect((await call('POST', `/bookings/${now.body.booking_id}/check-in`, undefined, owner)).status).toBe(400); // still a request
    await call('POST', `/bookings/${now.body.booking_id}/confirm`, undefined, owner);
    expect((await call('POST', `/bookings/${now.body.booking_id}/check-in`, undefined, otherGuest)).status).toBe(403);
    const inHouse = await call('POST', `/bookings/${now.body.booking_id}/check-in`, undefined, owner);
    expect(inHouse.body).toMatchObject({ status: 'checked_in' });
    expect(inHouse.body.checked_in_at).toBeTruthy();
    expect((await call('POST', `/bookings/${now.body.booking_id}/cancel`, undefined, otherGuest)).status).toBe(400);
    // Checked-in stays still block the dates.
    expect((await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: soon(3), endTime: soon(5) }, guest)).status).toBe(400);
    const out = await call('POST', `/bookings/${now.body.booking_id}/check-out`, undefined, owner);
    expect(out.body).toMatchObject({ status: 'completed' });
    expect((await call('POST', `/bookings/${now.body.booking_id}/check-out`, undefined, owner)).status).toBe(400);

    // Too early to check in a stay weeks away; the host can cancel it.
    const later = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(40, 13), endTime: night(41, 10) }, otherGuest);
    await call('POST', `/bookings/${later.body.booking_id}/confirm`, undefined, owner);
    expect((await call('POST', `/bookings/${later.body.booking_id}/check-in`, undefined, owner)).status).toBe(400);
    const cancelled = await call('POST', `/bookings/${later.body.booking_id}/host-cancel`, undefined, owner);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelled_by: 'host' });
    expect((await call('GET', '/bookings', undefined, otherGuest)).body.find((b: any) => b.booking_id === later.body.booking_id).status).toBe('cancelled');
  });

  it('keeps the number of guests for the guest and the host', async () => {
    const res = await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(60, 13), endTime: night(61, 10), guests: 2 }, guest);
    expect(res.body).toMatchObject({ guests: 2 });
    expect((await call('GET', '/bookings/received', undefined, owner)).body.find((b: any) => b.booking_id === res.body.booking_id)).toMatchObject({ guests: 2 });
    expect((await call('POST', '/bookings', { unitId, bookingType: 'reservation', startTime: night(70, 13), endTime: night(71, 10), guests: 0 }, guest)).status).toBe(400);
  });

  it('rejects a malformed booking id', async () => {
    expect((await call('POST', '/bookings/not-a-uuid/confirm', undefined, owner)).status).toBe(400);
  });
});
