import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { PaymentsService } from './paymentsService.js';
import { CreatePaymentDto } from './dto/createPaymentDto.js';

@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreatePaymentDto) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.paymentsService.create(userId, role, dto);
  }

  @Get()
  findAll(@Req() req: any) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.paymentsService.findAll(userId, role);
  }
}
