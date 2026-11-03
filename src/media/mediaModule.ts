import { Module } from '@nestjs/common';
import { MediaService } from './mediaService.js';
import { MediaController } from './mediaController.js';
import { StorageModule } from '../storage/storageModule.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [StorageModule, DatabaseModule],
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
