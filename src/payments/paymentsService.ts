import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreatePaymentDto } from './dto/createPaymentDto.js';
import { createHash } from 'crypto';

@Injectable()
export class PaymentsService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, role: string, dto: CreatePaymentDto) {
    // Only admin/owner/system for now (API integration later)
    if (role !== 'admin' && role !== 'owner') throw new ForbiddenException('Not allowed');

    if (dto.amount !== dto.platformCommission + dto.ownerPayout) {
      throw new BadRequestException('amount must equal platformCommission + ownerPayout');
    }

    const invoice = await this.db.query(`SELECT * FROM public.invoices WHERE invoice_id = $1`, [dto.invoiceId]);
    if (!invoice.rows[0]) throw new NotFoundException('Invoice not found');
    if (invoice.rows[0].status === 'paid' || invoice.rows[0].status === 'paid_offline' || invoice.rows[0].status === 'cancelled') {
      throw new BadRequestException('Invoice cannot be paid');
    }

    // owner auth check
    if (role === 'owner') {
      const owner = await this.db.query(
        `SELECT ba.user_id FROM public.invoices i
         LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
         LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
         LEFT JOIN public.rentable_units ru ON ru.unit_id = COALESCE(ag.unit_id, bk.unit_id)
         LEFT JOIN public.properties p ON p.property_id = ru.property_id
         LEFT JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE i.invoice_id = $1`,
        [dto.invoiceId],
      );
      if (owner.rows[0]?.user_id !== userId) throw new ForbiddenException('Not allowed');
    }

    const client = await this.db.getPool().connect();
    try {
      await client.query('BEGIN');
      const payment = await client.query(
        `INSERT INTO public.payments (invoice_id, amount, platform_commission, owner_payout, payment_method, provider_reference, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'successful')
         RETURNING *`,
        [dto.invoiceId, dto.amount, dto.platformCommission, dto.ownerPayout, dto.paymentMethod, dto.providerReference],
      );

      await client.query(
        `UPDATE public.invoices SET status = 'paid', paid_at = now(), updated_at = now() WHERE invoice_id = $1`,
        [dto.invoiceId],
      );

      const details = dto.transactionDetails || { invoiceId: dto.invoiceId, providerReference: dto.providerReference };
      const signatureHash = createHash('sha256').update(JSON.stringify(details) + payment.rows[0].payment_id).digest('hex');
      await client.query(
        `INSERT INTO public.payment_receipts (payment_id, invoice_id, transaction_details, signature_hash)
         VALUES ($1, $2, $3, $4)`,
        [payment.rows[0].payment_id, dto.invoiceId, details, signatureHash],
      );

      await client.query('COMMIT');
      return payment.rows[0];
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async findAll(userId: string, role: string) {
    if (role === 'admin') {
      const result = await this.db.query(`SELECT * FROM public.payments ORDER BY created_at DESC`);
      return result.rows;
    }
    if (role === 'owner') {
      const result = await this.db.query(
        `SELECT pmt.* FROM public.payments pmt
         JOIN public.invoices i ON i.invoice_id = pmt.invoice_id
         LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
         LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
         LEFT JOIN public.rentable_units ru ON ru.unit_id = COALESCE(ag.unit_id, bk.unit_id)
         LEFT JOIN public.properties pr ON pr.property_id = ru.property_id
         LEFT JOIN public.business_accounts ba ON ba.account_id = pr.account_id
         WHERE ba.user_id = $1
         ORDER BY pmt.created_at DESC`,
        [userId],
      );
      return result.rows;
    }
    const result = await this.db.query(
      `SELECT pmt.* FROM public.payments pmt
       JOIN public.invoices i ON i.invoice_id = pmt.invoice_id
       LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
       LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
       WHERE ag.tenant_id = $1 OR bk.user_id = $1
       ORDER BY pmt.created_at DESC`,
      [userId],
    );
    return result.rows;
  }
}
