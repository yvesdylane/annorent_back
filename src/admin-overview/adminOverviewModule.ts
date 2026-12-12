import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { AdminOverviewController } from './adminOverviewController.js';
import { AdminOverviewService } from './adminOverviewService.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AdminOverviewController],
  providers: [AdminOverviewService],
})
export class AdminOverviewModule {}
