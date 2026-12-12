import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AccountService } from './accountService.js';
import { UpdateBusinessDto, UpdateNotificationsDto, UpdateProfileDto } from './dto/accountDtos.js';

/** The signed-in user's own settings. */
@Controller('account')
@UseGuards(JwtAuthGuard)
export class AccountController {
  constructor(private readonly account: AccountService) {}

  private userId(req: any): string {
    return req.user?.userId || req.user?.sub;
  }

  @Get('profile')
  profile(@Req() req: any) {
    return this.account.getProfile(this.userId(req));
  }

  @Patch('profile')
  updateProfile(@Req() req: any, @Body() dto: UpdateProfileDto) {
    return this.account.updateProfile(this.userId(req), dto);
  }

  /** The owner's business account: its name is shown on listings. */
  @Get('business')
  business(@Req() req: any) {
    return this.account.getBusiness(this.userId(req));
  }

  @Patch('business')
  updateBusiness(@Req() req: any, @Body() dto: UpdateBusinessDto) {
    return this.account.updateBusiness(this.userId(req), dto);
  }

  @Get('notifications')
  notifications(@Req() req: any) {
    return this.account.getNotifications(this.userId(req));
  }

  @Patch('notifications')
  updateNotifications(@Req() req: any, @Body() dto: UpdateNotificationsDto) {
    return this.account.updateNotifications(this.userId(req), dto);
  }
}
