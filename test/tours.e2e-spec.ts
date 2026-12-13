/**
 * Virtual tours (issue #71) against a running server and Postgres: admins
 * upload 360° rooms, link them and publish; guests read published tours.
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

const scene = (name: string, blob: Blob = png()) => {
  const f = new FormData();
  f.set('name', name);
  f.set('file', blob, 'room.png');
  return f;
};

describe.skipIf(!API)('Virtual tours (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let guest = '';
  let admin = '';
  let homeId = '';
  let living = '';
  let kitchen = '';

  const row = async () => ((await call('GET', '/admin/tours', undefined, admin)).body as any[]).find((r) => r.unit_id === homeId);

  beforeAll(async () => {
    const email = `e2e.tour.owner.${stamp}@annorent.test`;
    owner = (await call('POST', '/auth/register', { name: 'E2E Tour Owner', email, password: 'GuestPass123' })).body.accessToken;
    guest = (await call('POST', '/auth/register', { name: 'E2E Tour Guest', email: `e2e.tour.guest.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
    const buildingId = (await call('POST', '/properties', { propertyType: 'building', name: `Résidence tour ${stamp}`, city: 'Kribi', town: 'Kribi', area: 'Mpangou' }, owner)).body.property_id;
    homeId = (await call('POST', '/rentable-units', { propertyId: buildingId, name: 'Flat T', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 90000, capacity: 2 }, owner)).body.unit_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM19', fullLegalName: 'E2E Tour Owner', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P19' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    owner = (await call('POST', '/auth/login', { email, password: 'GuestPass123' })).body.accessToken;
  });

  it('every listing shows up with its tour status; only admins manage tours', async () => {
    expect(await row()).toMatchObject({ unit_name: 'Flat T', tour_status: 'missing', scene_count: 0, owner_name: 'E2E Tour Owner' });
    expect((await call('GET', '/admin/tours', undefined, owner)).status).toBe(403);
    expect((await call('POST', `/admin/tours/${homeId}/scenes`, scene('Living room'), owner)).status).toBe(403);
    expect((await call('POST', `/admin/tours/${homeId}/publish`, {}, admin)).status).toBe(400); // no rooms
    expect((await call('GET', `/rentable-units/${homeId}/tour`)).status).toBe(404);
    // Owners can't sneak tour media through the photo upload.
    const f = new FormData();
    f.set('unitId', homeId);
    f.set('type', 'tour_3d');
    f.set('file', png(), 'x.png');
    expect((await call('POST', '/media/upload', f, owner)).status).toBe(400);
  });

  it('admins add rooms, link them and publish; guests walk through', async () => {
    expect((await call('POST', `/admin/tours/${homeId}/scenes`, scene(''), admin)).status).toBe(400);
    expect((await call('POST', `/admin/tours/${homeId}/scenes`, scene('Notes', new Blob(['hello'], { type: 'text/plain' })), admin)).status).toBe(400);
    let t = (await call('POST', `/admin/tours/${homeId}/scenes`, scene('Living room'), admin)).body;
    t = (await call('POST', `/admin/tours/${homeId}/scenes`, scene('Kitchen'), admin)).body;
    expect(t.scenes.map((s: any) => s.name)).toEqual(['Living room', 'Kitchen']);
    [living, kitchen] = t.scenes.map((s: any) => s.scene_id);
    expect((await row()).tour_status).toBe('draft');

    expect((await call('PATCH', `/admin/tours/${homeId}/scenes/${living}`, { links: [{ to: living, yaw: 0, pitch: 0 }] }, admin)).status).toBe(400);
    expect((await call('PATCH', `/admin/tours/${homeId}/scenes/${living}`, { links: [{ to: homeId, yaw: 0, pitch: 0 }] }, admin)).status).toBe(400);
    t = (await call('PATCH', `/admin/tours/${homeId}/scenes/${living}`, { links: [{ to: kitchen, yaw: 1.2, pitch: -0.1 }], startYaw: 0.5 }, admin)).body;
    await call('PATCH', `/admin/tours/${homeId}/scenes/${kitchen}`, { links: [{ to: living, yaw: -2, pitch: 0 }] }, admin);
    expect(t.scenes[0]).toMatchObject({ links: [{ to: kitchen, yaw: 1.2, pitch: -0.1 }], start_yaw: 0.5 });

    expect((await call('GET', `/rentable-units/${homeId}/tour`)).status).toBe(404); // draft
    const pub = await call('POST', `/admin/tours/${homeId}/publish`, { startSceneId: kitchen }, admin);
    expect(pub.status).toBe(200);
    expect(pub.body.start_scene_id).toBe(kitchen);
    expect((await row()).tour_status).toBe('published');

    const tour = (await call('GET', `/rentable-units/${homeId}/tour`)).body;
    expect(tour).toMatchObject({ unit_id: homeId, start_scene_id: kitchen });
    expect(tour.scenes).toHaveLength(2);
    expect((await fetch(`${API}/media/${tour.scenes[0].media_id}/file`)).status).toBe(200);
    expect((await call('GET', `/rentable-units/${homeId}`)).body.has_tour).toBe(true);
    // Tour images stay out of the photo gallery, and owners can't delete them.
    expect(((await call('GET', `/media/unit/${homeId}`)).body as any[]).some((m) => m.type === 'tour_3d')).toBe(false);
    expect((await call('DELETE', `/media/${tour.scenes[0].media_id}`, undefined, owner)).status).toBe(403);
    expect((await call('GET', `/admin/tours/${homeId}`, undefined, guest)).status).toBe(403);
  });

  it('removing a room drops arrows to it; unpublishing hides the tour', async () => {
    const t = (await call('DELETE', `/admin/tours/${homeId}/scenes/${kitchen}`, undefined, admin)).body;
    expect(t.scenes).toHaveLength(1);
    expect(t.scenes[0].links).toEqual([]);
    expect(t.start_scene_id).toBeNull();
    expect((await call('GET', `/rentable-units/${homeId}/tour`)).body.start_scene_id).toBe(living);
    await call('POST', `/admin/tours/${homeId}/unpublish`, undefined, admin);
    expect((await call('GET', `/rentable-units/${homeId}/tour`)).status).toBe(404);
    expect((await call('GET', `/rentable-units/${homeId}`)).body.has_tour).toBe(false);
  });
});
