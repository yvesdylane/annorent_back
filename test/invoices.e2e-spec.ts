/**
 * Rent invoices and payments recorded by the owner (issue #69) against a
 * running server and Postgres.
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

describe.skipIf(!API)('Rent invoices and payments (e2e)', () => {
  const stamp = Date.now();
  let owner = '';
  let tenant = '';
  let admin = '';
  let agreementId = '';
  let invoiceId = '';
  const today = new Date().toISOString().slice(0, 10);
  const invoice = () => ({ agreementId, amount: 150000, dueAt: '2031-01-05T00:00:00Z', periodStart: '2031-01-01', periodEnd: '2031-01-31' });

  beforeAll(async () => {
    const email = `e2e.inv.owner.${stamp}@annorent.test`;
    owner = (await call('POST', '/auth/register', { name: 'E2E Billing Owner', email, password: 'GuestPass123' })).body.accessToken;
    tenant = (await call('POST', '/auth/register', { name: 'E2E Paying Tenant', email: `e2e.inv.tenant.${stamp}@annorent.test`, password: 'GuestPass123' })).body.accessToken;
    admin = (await call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).body.accessToken;
    const buildingId = (await call('POST', '/properties', { propertyType: 'building', name: `Résidence rent ${stamp}`, city: 'Buea', town: 'Buea', area: 'Molyko' }, owner)).body.property_id;
    const homeId = (await call('POST', '/rentable-units', { propertyId: buildingId, name: 'Flat B', unitType: 'apartment', pricingModel: 'monthly', priceAmount: 150000, capacity: 2 }, owner)).body.unit_id;
    const kyc = new FormData();
    for (const [k, v] of Object.entries({ applicantType: 'individual', documentType: 'cni', documentNumber: 'CM17', fullLegalName: 'E2E Billing Owner', dateOfBirth: '1990-01-01', taxpayerIdNumber: 'P17' })) kyc.set(k, v);
    for (const f of ['id_front', 'id_back', 'selfie_with_id', 'taxpayer_id_proof']) kyc.set(f, png(), `${f}.png`);
    const applied = await call('POST', '/owner/kyc/apply', kyc, owner);
    await call('POST', `/admin/kyc/${applied.body.submission.id}/approve`, undefined, admin);
    await call('POST', `/admin/moderation/property/${homeId}/approve`, undefined, admin);
    owner = (await call('POST', '/auth/login', { email, password: 'GuestPass123' })).body.accessToken;
    const visit = await call('POST', '/property-visits', { propertyId: buildingId, unitId: homeId, scheduledTime: new Date(Date.now() + 3 * 86_400_000).toISOString() }, tenant);
    agreementId = (await call('POST', '/agreements', { visitId: visit.body.visit_id, agreedAmount: 150000, billingInterval: 'monthly', startDate: '2031-01-01' }, owner)).body.agreement_id;
  });

  it('rent is invoiced on an active agreement, by the owner', async () => {
    expect((await call('POST', '/invoices', invoice(), owner)).status).toBe(400); // still proposed
    await call('POST', `/agreements/${agreementId}/accept`, undefined, tenant);
    expect((await call('POST', '/invoices', invoice(), tenant)).status).toBe(403);
    const r = await call('POST', '/invoices', invoice(), owner);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'pending', my_side: 'owner', unit_name: 'Flat B', property_name: `Résidence rent ${stamp}`, tenant_name: 'E2E Paying Tenant', owner_name: 'E2E Billing Owner', receipt_id: null });
    invoiceId = r.body.invoice_id;
    expect((await call('POST', '/invoices', invoice(), owner)).status).toBe(400); // same period
    const seen = ((await call('GET', '/invoices', undefined, tenant)).body as any[]).find((i) => i.invoice_id === invoiceId);
    expect(seen.my_side).toBe('tenant');
  });

  it('only the owner records a payment; both see the signed receipt', async () => {
    expect((await call('GET', `/invoices/${invoiceId}/receipt`, undefined, tenant)).status).toBe(404);
    expect((await call('POST', `/invoices/${invoiceId}/record-payment`, { method: 'cash' }, tenant)).status).toBe(403);
    expect((await call('POST', `/invoices/${invoiceId}/cancel`, undefined, tenant)).status).toBe(403);
    expect((await call('POST', `/invoices/${invoiceId}/record-payment`, { method: 'cheque' }, owner)).status).toBe(400);
    expect((await call('POST', `/invoices/${invoiceId}/record-payment`, { method: 'cash', paidOn: '2099-01-01' }, owner)).status).toBe(400);
    const paid = await call('POST', `/invoices/${invoiceId}/record-payment`, { method: 'mobile_money', reference: 'MP240101.1234' }, owner);
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({ status: 'paid_offline', payment_method: 'mobile_money', payment_reference: 'MP240101.1234' });
    expect(paid.body.receipt_id).toBeTruthy();
    expect((await call('POST', `/invoices/${invoiceId}/record-payment`, { method: 'cash' }, owner)).status).toBe(400);
    const receipt = await call('GET', `/invoices/${invoiceId}/receipt`, undefined, tenant);
    expect(receipt.body.transaction_details).toMatchObject({ amount: 150000, currency: 'XAF', method: 'mobile_money', reference: 'MP240101.1234', paid_on: today, tenant: 'E2E Paying Tenant' });
    expect(receipt.body.signature_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await call('POST', `/invoices/${invoiceId}/cancel`, undefined, owner)).status).toBe(400);
  });

  it('several payments may share a reference or have none', async () => {
    const pay = async (period: string, body: object) => {
      const inv = await call('POST', '/invoices', { ...invoice(), periodStart: `${period}-01`, periodEnd: `${period}-20`, dueAt: `${period}-05T00:00:00Z` }, owner);
      return call('POST', `/invoices/${inv.body.invoice_id}/record-payment`, body, owner);
    };
    expect((await pay('2031-03', { method: 'cash' })).status).toBe(200);
    expect((await pay('2031-04', { method: 'cash' })).status).toBe(200);
    const again = await pay('2031-05', { method: 'mobile_money', reference: 'MP240101.1234' });
    expect(again.status).toBe(200);
    expect(again.body.payment_reference).toBe('MP240101.1234');
    expect((await pay('2031-06', { method: 'cash' })).body.payment_reference).toBeNull();
  });

  it('the owner can cancel an unpaid invoice', async () => {
    const second = await call('POST', '/invoices', { ...invoice(), periodStart: '2031-02-01', periodEnd: '2031-02-28', dueAt: '2031-02-05T00:00:00Z' }, owner);
    expect((await call('POST', `/invoices/${second.body.invoice_id}/cancel`, undefined, owner)).body.status).toBe('cancelled');
  });
});
