import { Module } from '@nestjs/common';
import { BookingsService } from './bookingsService.js';
import { BookingsController } from './bookingsController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [BookingsController],
  providers: [BookingsService],
  exports: [BookingsService],
})
export class BookingsModule {}
