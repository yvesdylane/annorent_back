import { Module } from '@nestjs/common';
import { AgreementsService } from './agreementsService.js';
import { AgreementsController } from './agreementsController.js';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [AgreementsController],
  providers: [AgreementsService],
  exports: [AgreementsService],
})
export class AgreementsModule {}
