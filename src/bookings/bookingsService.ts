import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { CreateBookingDto } from './dto/createBookingDto.js';

@Injectable()
export class BookingsService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, dto: CreateBookingDto) {
    const start = new Date(dto.startTime);
    const end = new Date(dto.endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new BadRequestException('Invalid dates');
    if (end <= start) throw new BadRequestException('endTime must be after startTime');

    // Check unit exists
    const unit = await this.db.query(`SELECT unit_id, status, property_id FROM public.rentable_units WHERE unit_id = $1 AND archived_at IS NULL`, [dto.unitId]);
    if (!unit.rows[0]) throw new NotFoundException('Unit not found');

    // Expire old pending bookings
    await this.db.query(
      `UPDATE public.bookings SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, now()), updated_at = now()
       WHERE unit_id = $1 AND status = 'pending' AND expires_at IS NOT NULL AND expires_at <= now()`,
      [dto.unitId],
    );

    // Check availability - no overlapping active/pending non-expired bookings
    const overlap = await this.db.query(
      `SELECT booking_id FROM public.bookings 
       WHERE unit_id = $1 
       AND status IN ('pending','active')
       AND NOT (end_time <= $2 OR start_time >= $3)`,
      [dto.unitId, start.toISOString(), end.toISOString()],
    );
    if (overlap.rows.length > 0) throw new BadRequestException('Unit not available for selected time range');

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 min hold
    const result = await this.db.query(
      `INSERT INTO public.bookings (user_id, unit_id, booking_type, start_time, end_time, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)
       RETURNING *`,
      [userId, dto.unitId, dto.bookingType, start.toISOString(), end.toISOString(), expiresAt.toISOString()],
    );
    return result.rows[0];
  }

  async findAll(userId: string, role: string) {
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
    if (booking.status === 'completed' || booking.status === 'cancelled') throw new BadRequestException('Cannot cancel this booking');
    const result = await this.db.query(
      `UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE booking_id = $1 RETURNING *`,
      [bookingId],
    );
    return result.rows[0];
  }
}
