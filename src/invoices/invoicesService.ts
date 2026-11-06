import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreateInvoiceDto } from './dto/createInvoiceDto.js';

@Injectable()
export class InvoicesService {
  constructor(private readonly db: DatabaseService) {}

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
       RETURNING *`,
      [dto.agreementId || null, dto.bookingId || null, dto.subscriptionId || null, dto.amount, dto.dueAt, dto.periodStart || null, dto.periodEnd || null],
    );
    return result.rows[0];
  }

  async findAll(userId: string, role: string) {
    if (role === 'admin') {
      const result = await this.db.query(`SELECT * FROM public.invoices ORDER BY issued_at DESC`);
      return result.rows;
    }
    if (role === 'owner') {
      const result = await this.db.query(
        `SELECT i.* FROM public.invoices i
         LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
         LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
         LEFT JOIN public.rentable_units ru ON ru.unit_id = COALESCE(ag.unit_id, bk.unit_id)
         LEFT JOIN public.properties p ON p.property_id = ru.property_id
         LEFT JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE ba.user_id = $1
         ORDER BY i.issued_at DESC`,
        [userId],
      );
      return result.rows;
    }
    // tenant
    const result = await this.db.query(
      `SELECT i.* FROM public.invoices i
       LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
       LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
       WHERE ag.tenant_id = $1 OR bk.user_id = $1
       ORDER BY i.issued_at DESC`,
      [userId],
    );
    return result.rows;
  }

  async findOne(userId: string, role: string, invoiceId: string) {
    const result = await this.db.query(`SELECT * FROM public.invoices WHERE invoice_id = $1`, [invoiceId]);
    if (!result.rows[0]) throw new NotFoundException('Invoice not found');
    const invoice = result.rows[0];
    if (role === 'admin') return invoice;
    if (role === 'owner') {
      const owner = await this.db.query(
        `SELECT ba.user_id FROM public.invoices i
         LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
         LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
         LEFT JOIN public.rentable_units ru ON ru.unit_id = COALESCE(ag.unit_id, bk.unit_id)
         LEFT JOIN public.properties p ON p.property_id = ru.property_id
         LEFT JOIN public.business_accounts ba ON ba.account_id = p.account_id
         WHERE i.invoice_id = $1`,
        [invoiceId],
      );
      if (owner.rows[0]?.user_id === userId) return invoice;
    }
    const tenant = await this.db.query(
      `SELECT 1 FROM public.invoices i
       LEFT JOIN public.agreements ag ON ag.agreement_id = i.agreement_id
       LEFT JOIN public.bookings bk ON bk.booking_id = i.booking_id
       WHERE i.invoice_id = $1 AND (ag.tenant_id = $2 OR bk.user_id = $2)`,
      [invoiceId, userId],
    );
    if (tenant.rows.length > 0) return invoice;
    throw new ForbiddenException('Not allowed');
  }

  async cancel(userId: string, role: string, invoiceId: string) {
    const invoice = await this.findOne(userId, role, invoiceId);
    if (invoice.status === 'paid' || invoice.status === 'paid_offline') throw new BadRequestException('Cannot cancel paid invoice');
    const result = await this.db.query(
      `UPDATE public.invoices SET status = 'cancelled', updated_at = now() WHERE invoice_id = $1 RETURNING *`,
      [invoiceId],
    );
    return result.rows[0];
  }
}
