/**
 * KYC more information: who is visiting, and the owner's suggested new time, against a running server and Postgres.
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

describe.skipIf(!API)('KYC: request more information (e2e)', () => {
  const stamp = Date.now();
  let applicant = '';
  let admin = '';

  const apply = async () => {
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM6', fullLegalName: 'E2E Applicant', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P6' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    return call('POST', '/owner/kyc/apply', kyc, applicant);
  };

  beforeAll(async () => {
    applicant = (await call('POST', '/auth/register', { name: 'E2E Applicant', email: `e2e.kyc.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
  });

  it('an admin asks for more information; the applicant sees it and applies again', async () => {
    const first = await apply();
    expect(first.status).toBe(201);
    const id = first.body.submission.id;
    expect((await call('POST', `/admin/kyc/${id}/request-info`, { message: 'short' }, admin)).status).toBe(400);
    expect((await call('POST', `/admin/kyc/${id}/request-info`, { message: 'The ID photo is blurry, please send a sharper one.' }, applicant)).status).toBe(403);
    const asked = await call('POST', `/admin/kyc/${id}/request-info`, { message: 'The ID photo is blurry, please send a sharper one.' }, admin);
    expect(asked.status).toBe(201);

    const status = await call('GET', '/owner/kyc/status', undefined, applicant);
    expect(status.body.submission).toMatchObject({ status: 'more_info', info_request: 'The ID photo is blurry, please send a sharper one.' });
    expect((await call('POST', `/admin/kyc/${id}/request-info`, { message: 'Asking a second time is refused.' }, admin)).status).toBe(400);

    const again = await apply();
    expect(again.status).toBe(201);
    expect((await call('GET', '/owner/kyc/status', undefined, applicant)).body.submission).toMatchObject({ status: 'under_review' });
    expect((await call('POST', `/admin/kyc/${again.body.submission.id}/approve`, undefined, admin)).status).toBe(201);
  });
});
