import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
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

  @Get(':id')
  findOne(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.findOne(userId, role, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.bookingsService.cancel(userId, role, id);
  }
}
