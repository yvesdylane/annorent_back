import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/dbModule.js';
import { ModerationController } from './moderationController.js';
import { ModerationService } from './moderationService.js';

@Module({
  imports: [DatabaseModule],
  controllers: [ModerationController],
  providers: [ModerationService],
})
export class ModerationModule {}
