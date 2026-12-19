import { Module } from '@nestjs/common';
import { PracticeController } from './practice.controller.js';
import { PracticeService } from './practice.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { OllamaModule } from '../ollama/ollama.module.js';
import { PromptModule } from '../prompt/prompt.module.js';
import { QuestionsModule } from '../questions/questions.module.js';

@Module({
  imports: [DatabaseModule, OllamaModule, PromptModule, QuestionsModule],
  controllers: [PracticeController],
  providers: [PracticeService],
})
export class PracticeModule {}
