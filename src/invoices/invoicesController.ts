import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { InvoicesService } from './invoicesService.js';
import { CreateInvoiceDto } from './dto/createInvoiceDto.js';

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
  findOne(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.findOne(userId, role, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.invoicesService.cancel(userId, role, id);
  }
}
