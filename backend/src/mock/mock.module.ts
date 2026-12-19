import { Module } from '@nestjs/common';
import { MockController } from './mock.controller.js';
import { MockService } from './mock.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { OllamaModule } from '../ollama/ollama.module.js';
import { PromptModule } from '../prompt/prompt.module.js';
import { QuestionsModule } from '../questions/questions.module.js';

@Module({
  imports: [DatabaseModule, OllamaModule, PromptModule, QuestionsModule],
  controllers: [MockController],
  providers: [MockService],
  exports: [MockService],
})
export class MockModule {}
