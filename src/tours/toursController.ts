import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { AdminGuard } from '../auth/guards/adminGuard.js';
import { ToursService } from './toursService.js';

class SceneLinkDto {
  @IsUUID() to: string;
  @IsNumber() @Min(-7) @Max(7) yaw: number;
  @IsNumber() @Min(-2) @Max(2) pitch: number;
}

export class UpdateSceneDto {
  @IsOptional() @IsString() @Length(1, 60) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(200) position?: number;
  @IsOptional() @IsNumber() @Min(-7) @Max(7) startYaw?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => SceneLinkDto) links?: SceneLinkDto[];
}

export class PublishTourDto {
  @IsOptional() @IsUUID() startSceneId?: string;
}

/** Admins build and publish virtual tours (issue #71). */
@Controller('admin/tours')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminToursController {
  constructor(private readonly tours: ToursService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.tours.list(status ?? 'all');
  }

  @Get(':unitId')
  get(@Param('unitId', ParseUUIDPipe) unitId: string) {
    return this.tours.get(unitId);
  }

  @Post(':unitId/scenes')
  @UseInterceptors(FileInterceptor('file'))
  addScene(@Param('unitId', ParseUUIDPipe) unitId: string, @UploadedFile() file: Express.Multer.File, @Body('name') name: string) {
    return this.tours.addScene(unitId, name, file);
  }

  @Patch(':unitId/scenes/:sceneId')
  updateScene(@Param('unitId', ParseUUIDPipe) unitId: string, @Param('sceneId', ParseUUIDPipe) sceneId: string, @Body() dto: UpdateSceneDto) {
    return this.tours.updateScene(unitId, sceneId, dto);
  }

  @Delete(':unitId/scenes/:sceneId')
  removeScene(@Param('unitId', ParseUUIDPipe) unitId: string, @Param('sceneId', ParseUUIDPipe) sceneId: string) {
    return this.tours.removeScene(unitId, sceneId);
  }

  @Post(':unitId/publish')
  @HttpCode(200)
  publish(@Req() req: any, @Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: PublishTourDto) {
    return this.tours.publish(unitId, req.user?.userId || req.user?.sub, dto.startSceneId);
  }

  @Post(':unitId/unpublish')
  @HttpCode(200)
  unpublish(@Param('unitId', ParseUUIDPipe) unitId: string) {
    return this.tours.unpublish(unitId);
  }
}

/** Guests read a published tour. */
@Controller('rentable-units')
export class PublicToursController {
  constructor(private readonly tours: ToursService) {}

  @Get(':id/tour')
  tour(@Param('id', ParseUUIDPipe) id: string) {
    return this.tours.publicTour(id);
  }
}
