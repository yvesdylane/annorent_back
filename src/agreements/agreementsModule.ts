import { Module } from '@nestjs/common';
import { AgreementsService } from './agreementsService.js';
import { AgreementsController } from './agreementsController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AgreementsController],
  providers: [AgreementsService],
  exports: [AgreementsService],
})
export class AgreementsModule {}
