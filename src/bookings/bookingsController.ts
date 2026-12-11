import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { BookingsService } from './bookingsService.js';
import { CreateBookingDto } from './dto/createBookingDto.js';

@Controller('bookings')
@UseGuards(JwtAuthGuard)
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateBookingDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.bookingsService.create(userId, dto);
  }

  @Get()
  findAll(@Req() req: any) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.findAll(userId, role);
  }

  /** Requests and bookings on the signed-in owner's units. Declared before :id. */
  @Get('received')
  findReceived(@Req() req: any) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.findReceived(userId, role);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.findOne(userId, role, id);
  }

  /** The unit's owner (or an admin) accepts a pending request. */
  @Post(':id/confirm')
  confirm(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.confirm(userId, role, id);
  }

  /** The unit's owner (or an admin) turns a pending request down. */
  @Post(':id/decline')
  decline(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.decline(userId, role, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.cancel(userId, role, id);
  }
}
