import { Controller, Delete, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwtAuthGuard.js';
import { FavoritesService } from './favoritesService.js';

/** Listings the signed-in user saved: kind "property" (a unit) or "stay" (a hotel). */
@Controller('favorites')
@UseGuards(JwtAuthGuard)
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  private userId(req: any): string {
    return req.user?.userId || req.user?.sub;
  }

  @Get()
  list(@Req() req: any) {
    return this.favorites.list(this.userId(req));
  }

  /** Idempotent: saving twice keeps the first save. */
  @Put(':kind/:id')
  add(@Req() req: any, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.favorites.add(this.userId(req), FavoritesService.kindOf(kind), id);
  }

  @Delete(':kind/:id')
  remove(@Req() req: any, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.favorites.remove(this.userId(req), FavoritesService.kindOf(kind), id);
  }
}
