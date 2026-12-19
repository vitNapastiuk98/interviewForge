import { Module } from '@nestjs/common';
import { PromptService } from './prompt.service.js';
import { DatabaseModule } from '../database/database.module.js';

@Module({
  imports: [DatabaseModule],
  providers: [PromptService],
  exports: [PromptService],
})
export class PromptModule {}
