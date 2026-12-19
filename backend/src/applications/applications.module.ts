import { Module } from '@nestjs/common';
import { ApplicationsController } from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { OllamaModule } from '../ollama/ollama.module.js';
import { PromptModule } from '../prompt/prompt.module.js';

@Module({
  imports: [DatabaseModule, OllamaModule, PromptModule],
  controllers: [ApplicationsController],
  providers: [ApplicationsService],
  exports: [ApplicationsService],
})
export class ApplicationsModule {}
