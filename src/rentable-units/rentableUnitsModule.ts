import { Module } from '@nestjs/common';
import { RentableUnitsService } from './rentableUnitsService.js';
import { RentableUnitsController } from './rentableUnitsController.js';
import { DatabaseModule } from '../db/dbModule.js';

@Module({
  imports: [DatabaseModule],
  controllers: [RentableUnitsController],
  providers: [RentableUnitsService],
  exports: [RentableUnitsService],
})
export class RentableUnitsModule {}
