import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { PropertyVisitsService } from './propertyVisitsService.js';
import { CreatePropertyVisitDto } from './dto/createPropertyVisitDto.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';
import { RescheduleVisitDto } from './dto/rescheduleVisitDto.js';

@Controller('property-visits')
@UseGuards(JwtAuthGuard)
export class PropertyVisitsController {
  constructor(private readonly propertyVisitsService: PropertyVisitsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreatePropertyVisitDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyVisitsService.create(userId, dto);
  }

  @Get()
  findAll(@Req() req: any, @Query() pagination: PaginationDto) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.findAll(userId, role, pagination);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.findOne(userId, role, id);
  }

  @Post(':id/confirm')
  confirm(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.confirm(userId, role, id);
  }

  @Post(':id/complete')
  complete(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.complete(userId, role, id);
  }

  @Post(':id/reschedule')
  reschedule(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RescheduleVisitDto) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.reschedule(userId, role, id, dto.scheduledTime);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.propertyVisitsService.cancel(userId, role, id);
  }
}
