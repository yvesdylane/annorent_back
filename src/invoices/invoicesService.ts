import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { DatabaseService } from '../db/databaseService.js';
import { EmailService } from '../email/emailService.js';
import type { RecordPaymentDto } from './dto/recordPaymentDto.js';
import { CreateInvoiceDto } from './dto/createInvoiceDto.js';

const RECEIPT_SECRET = process.env.RECEIPT_SECRET || process.env.JWT_SECRET || 'dev-receipt-secret';
const METHOD_LABEL: Record<string, string> = { cash: 'cash', mobile_money: 'mobile money', bank_transfer: 'bank transfer' };
const money = (n: number | string) => `${Number(n).toLocaleString('en-US')} FCFA`;

/** Every invoice with its home, both parties and the recorded payment. `$1` is the viewer. */
const SELECT = `
  SELECT i.*, CASE WHEN ba.user_id = $1 THEN 'owner' ELSE 'tenant' END AS my_side,
         ru.unit_id, ru.name AS unit_name, p.name AS property_name,
         COALESCE(ag.tenant_id, bk.user_id) AS tenant_id, t.name AS tenant_name, t.email AS tenant_email,
         ba.user_id AS owner_id, o.name AS owner_name, o.email AS owner_email, ba.business_name,
         pay.payment_method, pay.payer_reference AS payment_reference, pay.created_at AS payment_recorded_at,
         rc.receipt_id
  FROM public.invoices i
  LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
  LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
  LEFT JOIN public.rentable_units ru ON ru.unit_id = COALESCE(ag.unit_id, bk.unit_id)
  LEFT JOIN public.properties p ON p.property_id = ru.property_id
  LEFT JOIN public.business_accounts ba ON ba.account_id = p.account_id
  LEFT JOIN public.users t ON t.user_id = COALESCE(ag.tenant_id, bk.user_id)
  LEFT JOIN public.users o ON o.user_id = ba.user_id
  LEFT JOIN LATERAL (
    SELECT payment_id, payment_method, payer_reference, created_at FROM public.payments
    WHERE invoice_id = i.invoice_id AND status = 'successful' ORDER BY created_at DESC LIMIT 1
  ) pay ON true
  LEFT JOIN public.payment_receipts rc ON rc.payment_id = pay.payment_id`;

@Injectable()
export class InvoicesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
  ) {}

  async create(userId: string, role: string, dto: CreateInvoiceDto) {
    const parents = [dto.agreementId, dto.bookingId, dto.subscriptionId].filter(Boolean);
    if (parents.length !== 1) throw new BadRequestException('Exactly one parent (agreementId, bookingId, or subscriptionId) is required');

    // Authorization
    if (role === 'owner') {
      if (dto.agreementId) {
        const a = await this.db.query(
          `SELECT ba.user_id FROM public.agreements ag
           JOIN public.rentable_units ru ON ru.unit_id = ag.unit_id
           JOIN public.properties p ON p.property_id = ru.property_id
           JOIN public.business_accounts ba ON ba.account_id = p.account_id
           WHERE ag.agreement_id = $1`,
          [dto.agreementId],
        );
        if (a.rows[0]?.user_id !== userId) throw new ForbiddenException('Not allowed');
      } else if (dto.bookingId) {
        const b = await this.db.query(
          `SELECT ba.user_id FROM public.bookings bk
           JOIN public.rentable_units ru ON ru.unit_id = bk.unit_id
           JOIN public.properties p ON p.property_id = ru.property_id
           JOIN public.business_accounts ba ON ba.account_id = p.account_id
           WHERE bk.booking_id = $1`,
          [dto.bookingId],
        );
        if (b.rows[0]?.user_id !== userId) throw new ForbiddenException('Not allowed');
      } else if (dto.subscriptionId) {
        const s = await this.db.query(
          `SELECT ba.user_id FROM public.subscription_plans sp
           JOIN public.business_accounts ba ON ba.account_id = sp.account_id
           WHERE sp.subscription_id = $1`,
          [dto.subscriptionId],
        );
        if (s.rows[0]?.user_id !== userId) throw new ForbiddenException('Not allowed');
      }
    } else if (role !== 'admin') {
      throw new ForbiddenException('Only owners or admins can create invoices');
    }

    if ((dto.periodStart && !dto.periodEnd) || (!dto.periodStart && dto.periodEnd)) {
      throw new BadRequestException('periodStart and periodEnd must both be set or both null');
    }
    if (dto.periodStart && dto.periodEnd && new Date(dto.periodEnd) <= new Date(dto.periodStart)) {
      throw new BadRequestException('periodEnd must be after periodStart');
    }

    // Rent is invoiced on an active agreement (issue #69).
    if (dto.agreementId) {
      const ag = await this.db.query(`SELECT status FROM public.agreements WHERE agreement_id = $1`, [dto.agreementId]);
      if (!ag.rows[0]) throw new NotFoundException('Agreement not found');
      if (ag.rows[0].status !== 'active') throw new BadRequestException('Invoices can only be issued on an active agreement');
    }

    // Check duplicate for agreement period
    if (dto.agreementId && dto.periodStart) {
      const dup = await this.db.query(
        `SELECT invoice_id FROM public.invoices WHERE agreement_id = $1 AND period_start = $2`,
        [dto.agreementId, dto.periodStart],
      );
      if (dup.rows.length > 0) throw new BadRequestException('Invoice already exists for this agreement period');
    }

    const due = new Date(dto.dueAt);
    if (isNaN(due.getTime())) throw new BadRequestException('Invalid dueAt');

    const result = await this.db.query(
      `INSERT INTO public.invoices (agreement_id, booking_id, subscription_id, amount, due_at, period_start, period_end, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       RETURNING invoice_id`,
      [dto.agreementId || null, dto.bookingId || null, dto.subscriptionId || null, dto.amount, dto.dueAt, dto.periodStart || null, dto.periodEnd || null],
    );
    const invoice = await this.one(result.rows[0].invoice_id, userId);
    if (invoice.tenant_email) {
      const period = invoice.period_start ? ` for ${invoice.period_start} to ${invoice.period_end}` : '';
      await this.email.sendNotification(
        invoice.tenant_email,
        'New rent invoice on Annorent',
        `Hello ${invoice.tenant_name},\n\n${invoice.business_name ?? invoice.owner_name} issued an invoice of ${money(invoice.amount)}${period} for ${invoice.unit_name} · ${invoice.property_name}, due ${String(invoice.due_at).slice(0, 10)}.\n\nPay the owner as you agreed; they record the payment and you receive a receipt.`,
      );
    }
    return invoice;
  }

  /** Invoices where you're the tenant or the owner (admins: all). */
  async findAll(userId: string, role: string) {
    const where = role === 'admin' ? '' : 'WHERE ba.user_id = $1 OR COALESCE(ag.tenant_id, bk.user_id) = $1';
    return (await this.db.query(`${SELECT} ${where} ORDER BY i.issued_at DESC`, [userId])).rows;
  }

  async findOne(userId: string, role: string, invoiceId: string) {
    const invoice = await this.one(invoiceId, userId);
    if (role === 'admin' || invoice.owner_id === userId || invoice.tenant_id === userId) return invoice;
    throw new ForbiddenException('Not allowed');
  }

  /** Only the owner's side (or an admin) cancels an unpaid invoice. */
  async cancel(userId: string, role: string, invoiceId: string) {
    const invoice = await this.findOne(userId, role, invoiceId);
    if (invoice.owner_id !== userId && role !== 'admin') throw new ForbiddenException('Only the owner can cancel an invoice');
    if (invoice.status === 'paid' || invoice.status === 'paid_offline') throw new BadRequestException('Cannot cancel paid invoice');
    if (invoice.status === 'cancelled') throw new BadRequestException('Invoice is already cancelled');
    await this.db.query(`UPDATE public.invoices SET status = 'cancelled', updated_at = now() WHERE invoice_id = $1`, [invoiceId]);
    return this.one(invoiceId, userId);
  }

  /**
   * The owner records a payment the tenant made to them directly (issue #69):
   * no commission, the whole amount is the owner's. Stores the payment and a
   * signed receipt, marks the invoice paid_offline and emails the tenant.
   */
  async recordPayment(userId: string, role: string, invoiceId: string, dto: RecordPaymentDto) {
    const invoice = await this.findOne(userId, role, invoiceId);
    if (invoice.owner_id !== userId && role !== 'admin') throw new ForbiddenException('Only the owner records payments');
    if (invoice.status !== 'pending') throw new BadRequestException('Only an unpaid invoice can be marked paid');
    const paidOn = dto.paidOn ?? new Date().toISOString().slice(0, 10);
    if (paidOn > new Date().toISOString().slice(0, 10)) throw new BadRequestException('paidOn cannot be in the future');

    const details = {
      invoice_id: invoiceId,
      amount: Number(invoice.amount),
      currency: 'XAF',
      method: dto.method,
      reference: dto.reference?.trim() || null,
      paid_on: paidOn,
      period: invoice.period_start ? { start: invoice.period_start, end: invoice.period_end } : null,
      home: `${invoice.unit_name} · ${invoice.property_name}`,
      tenant: invoice.tenant_name,
      owner: invoice.business_name ?? invoice.owner_name,
      recorded_by: userId,
    };
    const signature = createHmac('sha256', RECEIPT_SECRET).update(JSON.stringify(details)).digest('hex');

    const client = await this.db.getPool().connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE public.invoices SET status = 'paid_offline', paid_at = $2::date, updated_at = now() WHERE invoice_id = $1 AND status = 'pending' RETURNING invoice_id`,
        [invoiceId, paidOn],
      );
      if (!updated.rowCount) throw new BadRequestException('Only an unpaid invoice can be marked paid');
      const payment = await client.query(
        // provider_reference is unique: owner-recorded payments use the invoice id there
        // (an invoice is paid once) and keep the tenant's reference apart (issue #72).
        `INSERT INTO public.payments (invoice_id, amount, platform_commission, owner_payout, payment_method, provider_reference, payer_reference, status)
         VALUES ($1, $2, 0, $2, $3, $4, $5, 'successful') RETURNING payment_id`,
        [invoiceId, invoice.amount, dto.method, `owner-recorded:${invoiceId}`, details.reference],
      );
      await client.query(
        `INSERT INTO public.payment_receipts (payment_id, invoice_id, transaction_details, signature_hash) VALUES ($1, $2, $3, $4)`,
        [payment.rows[0].payment_id, invoiceId, details, signature],
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    if (invoice.tenant_email) {
      await this.email.sendNotification(
        invoice.tenant_email,
        'Payment received: your Annorent receipt',
        `Hello ${invoice.tenant_name},\n\n${details.owner} recorded your payment of ${money(invoice.amount)} for ${details.home} on ${paidOn} (${METHOD_LABEL[dto.method]}${details.reference ? `, reference ${details.reference}` : ''}).\n\nThe receipt is in your Annorent account.`,
      );
    }
    return this.one(invoiceId, userId);
  }

  /** The receipt of a paid invoice, for either side. */
  async receipt(userId: string, role: string, invoiceId: string) {
    const invoice = await this.findOne(userId, role, invoiceId);
    if (!invoice.receipt_id) throw new NotFoundException('This invoice has no receipt yet');
    const r = await this.db.query(`SELECT receipt_id, payment_id, invoice_id, transaction_details, signature_hash, issued_at FROM public.payment_receipts WHERE receipt_id = $1`, [invoice.receipt_id]);
    return r.rows[0];
  }

  private async one(invoiceId: string, viewerId: string) {
    const row = (await this.db.query(`${SELECT} WHERE i.invoice_id = $2`, [viewerId, invoiceId])).rows[0];
    if (!row) throw new NotFoundException('Invoice not found');
    return row;
  }
}
