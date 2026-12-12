import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { InvoicesService } from './invoicesService.js';
import { CreateInvoiceDto } from './dto/createInvoiceDto.js';
import { RecordPaymentDto } from './dto/recordPaymentDto.js';

@Controller('invoices')
@UseGuards(JwtAuthGuard)
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateInvoiceDto) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.create(userId, role, dto);
  }

  @Get()
  findAll(@Req() req: any) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.findAll(userId, role);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.findOne(userId, role, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.cancel(userId, role, id);
  }

  @Post(':id/record-payment')
  @HttpCode(200)
  recordPayment(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordPaymentDto) {
    return this.invoicesService.recordPayment(req.user?.userId || req.user?.sub, req.user?.role, id, dto);
  }

  @Get(':id/receipt')
  receipt(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoicesService.receipt(req.user?.userId || req.user?.sub, req.user?.role, id);
  }
}
