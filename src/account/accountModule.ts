import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { AccountController } from './accountController.js';
import { AccountService } from './accountService.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AccountController],
  providers: [AccountService],
  exports: [AccountService],
})
export class AccountModule {}
