import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AdminGuard } from '../auth/guards/adminGuard.js';
import { AdminUsersService } from './adminUsersService.js';

export class AdminReasonDto {
  /** Sent to the user by email. */
  @IsString()
  @Length(10, 500)
  reason: string;
}

/** Account management for admins (issue #57). */
@Controller('admin/users')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post(':id/suspend')
  @HttpCode(200)
  suspend(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto) {
    return this.users.suspend(id, req.user?.userId || req.user?.sub, dto.reason);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  reactivate(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.reactivate(id, req.user?.userId || req.user?.sub);
  }

  @Post(':id/revoke-verification')
  @HttpCode(200)
  revoke(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto) {
    return this.users.revokeVerification(id, req.user?.userId || req.user?.sub, dto.reason);
  }

  @Post(':id/restore-verification')
  @HttpCode(200)
  restore(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.restoreVerification(id, req.user?.userId || req.user?.sub);
  }
}
