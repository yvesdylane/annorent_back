import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { RequireVerifiedOwnerGuard } from '../auth/guards/requireVerifiedOwnerGuard.js';
import { PropertyService } from './propertyService.js';
import { CreatePropertyDto } from './dto/createPropertyDto.js';
import { UpdatePropertyDto } from './dto/updatePropertyDto.js';
import { ListPropertiesDto } from './dto/listPropertiesDto.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';

@Controller('properties')
export class PropertyController {
  constructor(private readonly propertyService: PropertyService) {}

  @Get()
  listAll(@Query() query: ListPropertiesDto) {
    return this.propertyService.listAll(query);
  }

  @Get('cities')
  listCities() {
    return this.propertyService.listCities();
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  listMine(@Req() req: any, @Query() pagination: PaginationDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.listMine(userId, pagination);
  }

  @Get('mine/:id')
  @UseGuards(JwtAuthGuard)
  getMine(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.getOwned(userId, id);
  }

  @Get(':id')
  getById(@Param('id', ParseUUIDPipe) id: string) {
    return this.propertyService.getById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  create(@Req() req: any, @Body() dto: CreatePropertyDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.create(userId, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  update(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePropertyDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.update(userId, id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  archive(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    const userId = req.user?.userId || req.user?.sub;
    return this.propertyService.archive(userId, id);
  }
}
