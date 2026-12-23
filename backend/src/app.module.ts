import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiExceptionFilter } from './api-exception.filter.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { OllamaModule } from './ollama/ollama.module.js';
import { PromptModule } from './prompt/prompt.module.js';
import { QuestionsModule } from './questions/questions.module.js';
import { ApplicationsModule } from './applications/applications.module.js';
import { PracticeModule } from './practice/practice.module.js';
import { MockModule } from './mock/mock.module.js';
import { DesignModule } from './design/design.module.js';
import { ProgressModule } from './progress/progress.module.js';
import { CvModule } from './cv/cv.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { OpportunitiesModule } from './opportunities/opportunities.module.js';
import { SecurityMiddleware } from './security.middleware.js';
import { FrontendMiddleware } from './frontend.middleware.js';
import { SettingsController } from './settings.controller.js';
import { TopicsController } from './topics.controller.js';
import { AppController } from './app.controller.js';
import { PromptsController } from './prompts.controller.js';
import { AppService } from './app.service.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    OllamaModule,
    PromptModule,
    QuestionsModule,
    ApplicationsModule,
    PracticeModule,
    MockModule,
    DesignModule,
    ProgressModule,
    CvModule,
    ActivityModule,
    JobsModule,
    OpportunitiesModule,
  ],
  controllers: [AppController, SettingsController, TopicsController, PromptsController],
  providers: [AppService, { provide: APP_FILTER, useClass: ApiExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecurityMiddleware, FrontendMiddleware).forRoutes('*');
  }
}
