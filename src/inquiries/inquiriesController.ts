import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { InquiriesService } from './inquiriesService.js';
import { CreateInquiryDto } from './dto/createInquiryDto.js';
import { ReplyInquiryDto } from './dto/replyInquiryDto.js';

@Controller('inquiries')
@UseGuards(JwtAuthGuard)
export class InquiriesController {
  constructor(private readonly inquiries: InquiriesService) {}

  private who(req: any) {
    return { userId: req.user?.userId || req.user?.sub, role: req.user?.role };
  }

  /** A signed-in guest asks about a listing. */
  @Post()
  create(@Req() req: any, @Body() dto: CreateInquiryDto) {
    return this.inquiries.create(this.who(req).userId, dto);
  }

  /** The signed-in user's own inquiries, with the owner's reply. */
  @Get()
  findMine(@Req() req: any) {
    return this.inquiries.findMine(this.who(req).userId);
  }

  /** Inquiries on the signed-in owner's listings. */
  @Get('received')
  findReceived(@Req() req: any) {
    const { userId, role } = this.who(req);
    return this.inquiries.findReceived(userId, role);
  }

  @Post(':id/reply')
  reply(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyInquiryDto) {
    const { userId, role } = this.who(req);
    return this.inquiries.reply(userId, role, id, dto.message);
  }

  @Post(':id/close')
  close(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const { userId, role } = this.who(req);
    return this.inquiries.close(userId, role, id);
  }

  @Post(':id/reopen')
  reopen(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const { userId, role } = this.who(req);
    return this.inquiries.reopen(userId, role, id);
  }
}
