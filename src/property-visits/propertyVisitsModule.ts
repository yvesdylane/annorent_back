import { Module } from '@nestjs/common';
import { PropertyVisitsService } from './propertyVisitsService.js';
import { PropertyVisitsController } from './propertyVisitsController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [PropertyVisitsController],
  providers: [PropertyVisitsService],
  exports: [PropertyVisitsService],
})
export class PropertyVisitsModule {}
