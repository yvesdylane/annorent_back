import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AdminGuard } from '../auth/guards/adminGuard.js';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES, ComplaintsService, type ComplaintCategory, type ComplaintStatus } from './complaintsService.js';

export class CreateComplaintDto {
  @IsOptional() @IsIn(['property', 'stay']) listingKind?: 'property' | 'stay';
  @IsOptional() @IsUUID() listingId?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsIn(COMPLAINT_CATEGORIES) category: ComplaintCategory;
  @IsString() @Length(20, 2000) message: string;
}

export class UpdateComplaintDto {
  @IsIn(COMPLAINT_STATUSES) status: ComplaintStatus;
  /** Shown to the reporter when the report is resolved. */
  @IsOptional() @IsString() @Length(0, 1000) note?: string;
}

const userId = (req: any) => req.user?.userId || req.user?.sub;

@Controller('complaints')
@UseGuards(JwtAuthGuard)
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateComplaintDto) {
    return this.complaints.create(userId(req), dto);
  }

  @Get('mine')
  mine(@Req() req: any) {
    return this.complaints.mine(userId(req));
  }
}

@Controller('admin/complaints')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  /** status: open, investigating, resolved, or all (default). */
  @Get()
  list(@Query('status') status?: string) {
    return this.complaints.list(status);
  }

  @Patch(':id')
  update(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateComplaintDto) {
    return this.complaints.update(id, userId(req), dto.status, dto.note);
  }
}
