import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { EmailModule } from '../email/emailModule.js';
import { AdminUsersController } from './adminUsersController.js';
import { AdminUsersService } from './adminUsersService.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [AdminUsersController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
