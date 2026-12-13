import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';
import { StorageModule } from '../storage/storageModule.js';
import { AdminToursController, PublicToursController } from './toursController.js';
import { ToursService } from './toursService.js';

@Module({
  imports: [DatabaseModule, EmailModule, StorageModule],
  controllers: [AdminToursController, PublicToursController],
  providers: [ToursService],
})
export class ToursModule {}
