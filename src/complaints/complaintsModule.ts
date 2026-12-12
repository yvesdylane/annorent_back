import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';
import { AdminComplaintsController, ComplaintsController } from './complaintsController.js';
import { ComplaintsService } from './complaintsService.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [ComplaintsController, AdminComplaintsController],
  providers: [ComplaintsService],
})
export class ComplaintsModule {}
