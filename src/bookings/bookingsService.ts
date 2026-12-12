import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { BA_JOIN, UNIT_VISIBLE } from '../common/visibility.js';
import { CreateBookingDto } from './dto/createBookingDto.js';

/** How long a booking request waits for the host before it lapses. */
export function requestHoldMs(): number {
  const hours = Number(process.env.BOOKING_REQUEST_HOLD_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 48) * 60 * 60 * 1000;
}

/** Booking columns plus what a host needs to answer a request. */
const RECEIVED_COLUMNS = `bk.*, ru.name AS unit_name, ru.unit_type, ru.pricing_model, ru.price_amount,
  p.property_id, p.name AS property_name, p.property_type, p.city,
  u.name AS guest_name, u.email AS guest_email, u.phone_number AS guest_phone`;

@Injectable()
export class BookingsService {
  constructor(private readonly db: DatabaseService) {}

  /** Lapses pending requests whose hold has passed (optionally for one unit). */
  private async expirePending(unitId?: string) {
    await this.db.query(
      `UPDATE public.bookings SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, now()), updated_at = now()
       WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= now()${unitId ? ' AND unit_id = $1' : ''}`,
      unitId ? [unitId] : [],
    );
  }

  async create(userId: string, dto: CreateBookingDto) {
    const start = new Date(dto.startTime);
    const end = new Date(dto.endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new BadRequestException('Invalid dates');
    if (end <= start) throw new BadRequestException('endTime must be after startTime');

    // Check unit exists
    // Only listings others can see can be booked (issue #55).
    const unit = await this.db.query(
      `SELECT ru.unit_id, ru.status, ru.property_id FROM public.rentable_units ru
       JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
       WHERE ru.unit_id = $1 AND ru.archived_at IS NULL AND p.archived_at IS NULL AND ${UNIT_VISIBLE}`,
      [dto.unitId],
    );
    if (!unit.rows[0]) throw new NotFoundException('Unit not found');
    if (unit.rows[0].status !== 'available') throw new ConflictException('This unit is not available for booking');

    await this.expirePending(dto.unitId);

    // Check availability - no overlapping active/pending non-expired bookings
    const overlap = await this.db.query(
      `SELECT booking_id FROM public.bookings 
       WHERE unit_id = $1 
       AND status IN ('pending','active','checked_in')
       AND NOT (end_time <= $2 OR start_time >= $3)`,
      [dto.unitId, start.toISOString(), end.toISOString()],
    );
    if (overlap.rows.length > 0) throw new BadRequestException('Unit not available for selected time range');

    // The request waits for the host's answer (POST /bookings/:id/confirm or /decline).
    const expiresAt = new Date(Date.now() + requestHoldMs());
    const result = await this.db.query(
      `INSERT INTO public.bookings (user_id, unit_id, booking_type, start_time, end_time, status, expires_at, guests)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7)
       RETURNING *`,
      [userId, dto.unitId, dto.bookingType, start.toISOString(), end.toISOString(), expiresAt.toISOString(), dto.guests ?? null],
    );
    return result.rows[0];
  }

  async findAll(userId: string, role: string) {
    await this.expirePending();
    if (role === 'admin') {
      const result = await this.db.query(`SELECT * FROM public.bookings ORDER BY created_at DESC`);
      return result.rows;
    }
    const result = await this.db.query(`SELECT * FROM public.bookings WHERE user_id = $1 ORDER BY created_at DESC`, [userId]);
    return result.rows;
  }

  async findOne(userId: string, role: string, bookingId: string) {
    const result = await this.db.query(`SELECT * FROM public.bookings WHERE booking_id = $1`, [bookingId]);
    if (!result.rows[0]) throw new NotFoundException('Booking not found');
    const booking = result.rows[0];
    if (role !== 'admin' && booking.user_id !== userId) throw new ForbiddenException('Not allowed');
    return booking;
  }

  async cancel(userId: string, role: string, bookingId: string) {
    const booking = await this.findOne(userId, role, bookingId);
    if (['completed', 'cancelled', 'declined', 'checked_in'].includes(booking.status)) throw new BadRequestException('Cannot cancel this booking');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'guest', updated_at = now() WHERE booking_id = $1 RETURNING *`,
      [bookingId],
    );
    return result.rows[0];
  }

  /** Requests and bookings on the units of the signed-in owner (all of them for an admin). */
  async findReceived(userId: string, role: string) {
    await this.expirePending();
    const base = `SELECT ${RECEIVED_COLUMNS} FROM public.bookings bk
      JOIN public.rentable_units ru ON ru.unit_id = bk.unit_id
      JOIN public.properties p ON p.property_id = ru.property_id
      JOIN public.business_accounts ba ON ba.account_id = p.account_id
      JOIN public.users u ON u.user_id = bk.user_id`;
    const result =
      role === 'admin'
        ? await this.db.query(`${base} ORDER BY bk.start_time ASC`)
        : await this.db.query(`${base} WHERE ba.user_id = $1 ORDER BY bk.start_time ASC`, [userId]);
    return result.rows;
  }

  /** The booking, if the signed-in user owns its unit (or is an admin). */
  private async findForHost(userId: string, role: string, bookingId: string) {
    const result = await this.db.query(
      `SELECT bk.*, ba.user_id AS host_id FROM public.bookings bk
       JOIN public.rentable_units ru ON ru.unit_id = bk.unit_id
       JOIN public.properties p ON p.property_id = ru.property_id
       JOIN public.business_accounts ba ON ba.account_id = p.account_id
       WHERE bk.booking_id = $1`,
      [bookingId],
    );
    const booking = result.rows[0];
    if (!booking) throw new NotFoundException('Booking not found');
    if (role !== 'admin' && booking.host_id !== userId) throw new ForbiddenException('Not allowed');
    return booking;
  }

  async confirm(userId: string, role: string, bookingId: string) {
    const booking = await this.findForHost(userId, role, bookingId);
    if (booking.status !== 'pending') throw new BadRequestException('Only pending requests can be confirmed');
    if (booking.expires_at && new Date(booking.expires_at).getTime() <= Date.now()) {
      await this.expirePending(booking.unit_id);
      throw new BadRequestException('This request has expired');
    }
    const overlap = await this.db.query(
      `SELECT booking_id FROM public.bookings
       WHERE unit_id = $1 AND booking_id <> $2 AND status IN ('active', 'checked_in')
       AND NOT (end_time <= $3 OR start_time >= $4)`,
      [booking.unit_id, bookingId, booking.start_time, booking.end_time],
    );
    if (overlap.rows.length > 0) throw new BadRequestException('Another confirmed booking overlaps these dates');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'active', expires_at = NULL, decided_at = now(), updated_at = now()
       WHERE booking_id = $1 AND status = 'pending' RETURNING *`,
      [bookingId],
    );
    if (!result.rows[0]) throw new BadRequestException('Only pending requests can be confirmed');
    return result.rows[0];
  }

  async decline(userId: string, role: string, bookingId: string) {
    const booking = await this.findForHost(userId, role, bookingId);
    if (booking.status !== 'pending') throw new BadRequestException('Only pending requests can be declined');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'declined', expires_at = NULL, decided_at = now(), updated_at = now()
       WHERE booking_id = $1 AND status = 'pending' RETURNING *`,
      [bookingId],
    );
    if (!result.rows[0]) throw new BadRequestException('Only pending requests can be declined');
    return result.rows[0];
  }

  /** The guest has arrived: from the day before the stay starts. */
  async checkIn(userId: string, role: string, bookingId: string) {
    const booking = await this.findForHost(userId, role, bookingId);
    if (booking.status !== 'active') throw new BadRequestException('Only confirmed bookings can be checked in');
    if (new Date(booking.start_time).getTime() - Date.now() > 24 * 60 * 60 * 1000) throw new BadRequestException('Too early to check in this guest');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'checked_in', checked_in_at = now(), updated_at = now() WHERE booking_id = $1 AND status = 'active' RETURNING *`,
      [bookingId],
    );
    if (!result.rows[0]) throw new BadRequestException('Only confirmed bookings can be checked in');
    return result.rows[0];
  }

  /** The guest has left: the stay is complete. */
  async checkOut(userId: string, role: string, bookingId: string) {
    const booking = await this.findForHost(userId, role, bookingId);
    if (booking.status !== 'checked_in') throw new BadRequestException('Only checked-in guests can be checked out');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'completed', checked_out_at = now(), updated_at = now() WHERE booking_id = $1 AND status = 'checked_in' RETURNING *`,
      [bookingId],
    );
    if (!result.rows[0]) throw new BadRequestException('Only checked-in guests can be checked out');
    return result.rows[0];
  }

  /** The host cancels a confirmed booking (the guest sees it as cancelled). */
  async hostCancel(userId: string, role: string, bookingId: string) {
    const booking = await this.findForHost(userId, role, bookingId);
    if (booking.status !== 'active') throw new BadRequestException('Only confirmed bookings can be cancelled by the host');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'host', updated_at = now() WHERE booking_id = $1 AND status = 'active' RETURNING *`,
      [bookingId],
    );
    if (!result.rows[0]) throw new BadRequestException('Only confirmed bookings can be cancelled by the host');
    return result.rows[0];
  }
}
