import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AdminGuard } from '../auth/guards/adminGuard.js';
import { ModerationService } from './moderationService.js';

export class ModerationNoteDto {
  /** What the owner should change, or why it was rejected. */
  @IsString()
  @Length(10, 500)
  note: string;
}

/** Admin review of listings before they go live. */
@Controller('admin/moderation')
@UseGuards(JwtAuthGuard, AdminGuard)
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  /** status: pending_review (default), approved, changes_requested, rejected, or all. */
  @Get()
  list(@Query('status') status?: string) {
    return this.moderation.list(status);
  }

  @Post(':kind/:id/approve')
  approve(@Req() req: any, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.moderation.approve(ModerationService.kindOf(kind), id, req.user?.userId || req.user?.sub);
  }

  @Post(':kind/:id/request-changes')
  requestChanges(@Req() req: any, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerationNoteDto) {
    return this.moderation.requestChanges(ModerationService.kindOf(kind), id, req.user?.userId || req.user?.sub, dto.note);
  }

  @Post(':kind/:id/reject')
  reject(@Req() req: any, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerationNoteDto) {
    return this.moderation.reject(ModerationService.kindOf(kind), id, req.user?.userId || req.user?.sub, dto.note);
  }
}
