import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AgreementsService } from './agreementsService.js';
import { CreateAgreementDto } from './dto/createAgreementDto.js';

@Controller('agreements')
@UseGuards(JwtAuthGuard)
export class AgreementsController {
  constructor(private readonly agreementsService: AgreementsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateAgreementDto) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.agreementsService.create(userId, role, dto);
  }

  @Get()
  findAll(@Req() req: any) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.agreementsService.findAll(userId, role);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.agreementsService.findOne(userId, role, id);
  }

  @Post(':id/accept')
  accept(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.agreementsService.accept(userId, role, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    const role = req.user?.role;
    return this.agreementsService.cancel(userId, role, id);
  }

  @Post(':id/decline')
  decline(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.agreementsService.decline(req.user?.userId || req.user?.sub, req.user?.role, id);
  }

  @Post(':id/end')
  end(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.agreementsService.end(req.user?.userId || req.user?.sub, req.user?.role, id);
  }
}
