import { Module } from '@nestjs/common';
import { InvoicesService } from './invoicesService.js';
import { InvoicesController } from './invoicesController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [InvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
