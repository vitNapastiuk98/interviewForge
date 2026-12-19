import { Module } from '@nestjs/common';
import { CvController } from './cv.controller.js';
import { CvService } from './cv.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { OllamaModule } from '../ollama/ollama.module.js';
import { PromptModule } from '../prompt/prompt.module.js';

@Module({
  imports: [DatabaseModule, OllamaModule, PromptModule],
  controllers: [CvController],
  providers: [CvService],
  exports: [CvService],
})
export class CvModule {}
