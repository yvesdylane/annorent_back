import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { RequireVerifiedOwnerGuard } from '../auth/guards/requireVerifiedOwnerGuard.js';
import { PropertyService } from './propertyService.js';
import { CreatePropertyDto } from './dto/createPropertyDto.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';

@Controller('properties')
export class PropertyController {
  constructor(private readonly propertyService: PropertyService) {}

  @Get()
  listAll(@Query() pagination: PaginationDto) {
    return this.propertyService.listAll(pagination);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  listMine(@Req() req: any, @Query() pagination: PaginationDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.listMine(userId, pagination);
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.propertyService.getById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  create(@Req() req: any, @Body() dto: CreatePropertyDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.create(userId, dto);
  }
}
