import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { RequireVerifiedOwnerGuard } from '../auth/guards/requireVerifiedOwnerGuard.js';
import { RentableUnitsService } from './rentableUnitsService.js';
import { CreateRentableUnitDto } from './dto/createRentableUnitDto.js';
import { UpdateRentableUnitDto } from './dto/updateRentableUnitDto.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';

@Controller('rentable-units')
export class RentableUnitsController {
  constructor(private readonly rentableUnitsService: RentableUnitsService) {}

  @Get()
  listAll(
    @Query('propertyId') propertyId?: string,
    @Query('unitType') unitType?: string,
    @Query('pricingModel') pricingModel?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query() pagination?: PaginationDto,
  ) {
    if (propertyId) {
      return this.rentableUnitsService.listByProperty(propertyId, pagination, { unitType, pricingModel, minPrice: minPrice ? Number(minPrice) : undefined, maxPrice: maxPrice ? Number(maxPrice) : undefined });
    }
    return this.rentableUnitsService.listAll(pagination, { unitType, pricingModel, minPrice: minPrice ? Number(minPrice) : undefined, maxPrice: maxPrice ? Number(maxPrice) : undefined });
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  listMine(@Req() req: any, @Query() pagination: PaginationDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.rentableUnitsService.listMine(userId, pagination);
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.rentableUnitsService.getById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  create(@Req() req: any, @Body() dto: CreateRentableUnitDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.rentableUnitsService.create(userId, dto);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  update(@Req() req: any, @Param('id') id: string, @Body() dto: UpdateRentableUnitDto) {
    const userId = req.user?.userId || req.user?.sub;
    return this.rentableUnitsService.update(userId, id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  remove(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.userId || req.user?.sub;
    return this.rentableUnitsService.remove(userId, id);
  }
}
