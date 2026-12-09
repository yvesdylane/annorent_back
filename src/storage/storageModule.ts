import { Module } from '@nestjs/common';
import { LocalStorageService } from './localStorageService.js';

@Module({
  providers: [LocalStorageService],
  exports: [LocalStorageService],
})
export class StorageModule {}
