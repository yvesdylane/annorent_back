import { Module } from '@nestjs/common';
import { PaymentsService } from './paymentsService.js';
import { PaymentsController } from './paymentsController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
