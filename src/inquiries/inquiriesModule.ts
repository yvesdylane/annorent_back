import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';
import { InquiriesController } from './inquiriesController.js';
import { InquiriesService } from './inquiriesService.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [InquiriesController],
  providers: [InquiriesService],
})
export class InquiriesModule {}
