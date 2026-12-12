import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { FavoritesController } from './favoritesController.js';
import { FavoritesService } from './favoritesService.js';

@Module({
  imports: [DatabaseModule],
  controllers: [FavoritesController],
  providers: [FavoritesService],
})
export class FavoritesModule {}
