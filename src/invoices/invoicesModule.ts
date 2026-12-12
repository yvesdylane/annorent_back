import { Module } from '@nestjs/common';
import { InvoicesService } from './invoicesService.js';
import { InvoicesController } from './invoicesController.js';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [InvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
