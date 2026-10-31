import { Module } from '@nestjs/common';
import { PropertyService } from './propertyService.js';
import { PropertyController } from './propertyController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [PropertyController],
  providers: [PropertyService],
  exports: [PropertyService],
})
export class PropertyModule {}
