import { Body, Controller, Delete, Get, Param, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { RequireVerifiedOwnerGuard } from '../auth/guards/requireVerifiedOwnerGuard.js';
import { MediaService } from './mediaService.js';
import * as fs from 'fs';
import type { Response } from 'express';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @Req() req: any,
    @Query('propertyId') propertyId: string | undefined,
    @Query('unitId') unitId: string | undefined,
    @Query('type') type: string | undefined,
    @Query('position') position: string | undefined,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const userId = req.user?.userId || req.user?.sub;
    return this.mediaService.upload(userId, propertyId, unitId, type, position ? Number(position) : undefined, file);
  }

  @Get('property/:propertyId')
  listByProperty(@Param('propertyId') propertyId: string) {
    return this.mediaService.listByProperty(propertyId);
  }

  @Get('unit/:unitId')
  listByUnit(@Param('unitId') unitId: string) {
    return this.mediaService.listByUnit(unitId);
  }

  @Get(':mediaId/file')
  async getFile(@Param('mediaId') mediaId: string, @Res() res: Response) {
    const db = (this.mediaService as any).db;
    const result = await db.query(`SELECT storage_key, type FROM public.media WHERE media_id = $1`, [mediaId]);
    if (!result.rows[0]) return res.status(404).send('Not found');
    const storage = this.mediaService.getStorageService();
    const absPath = storage.getAbsolutePath(result.rows[0].storage_key);
    if (!fs.existsSync(absPath)) return res.status(404).send('File not found');
    if (result.rows[0].type === 'video') {
      res.setHeader('Content-Type', 'video/mp4');
    } else {
      res.setHeader('Content-Type', 'image/jpeg');
    }
    const stream = fs.createReadStream(absPath);
    return stream.pipe(res);
  }

  @Delete(':mediaId')
  @UseGuards(JwtAuthGuard, RequireVerifiedOwnerGuard)
  remove(@Req() req: any, @Param('mediaId') mediaId: string) {
    const userId = req.user?.userId || req.user?.sub;
    return this.mediaService.remove(userId, mediaId);
  }
}
