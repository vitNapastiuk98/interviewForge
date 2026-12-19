import { Module } from '@nestjs/common';
import { DesignController } from './design.controller.js';
import { DesignService } from './design.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { OllamaModule } from '../ollama/ollama.module.js';
import { PromptModule } from '../prompt/prompt.module.js';

@Module({
  imports: [DatabaseModule, OllamaModule, PromptModule],
  controllers: [DesignController],
  providers: [DesignService],
  exports: [DesignService],
})
export class DesignModule {}
