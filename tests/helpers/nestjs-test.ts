import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../../backend/src/app.module.js';
import { DatabaseService } from '../../backend/src/database/database.service.js';
import { ConfigService } from '@nestjs/config';
import { OllamaService } from '../../backend/src/ollama/ollama.service.js';
import supertest from 'supertest';
import { configureApp } from '../../backend/src/app.setup.js';

interface TestAppOptions {
  dataDir?: string;
  ollamaMock?: Partial<OllamaService>;
}

export async function createTestApp(options: TestAppOptions = {}) {
  const mockConfigService = {
    get: (key: string, defaultValue?: unknown) => {
      if (key === 'DATA_DIR') return options.dataDir;
      return defaultValue;
    },
  };

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(ConfigService)
    .useValue(mockConfigService)
    .compile();

  const app: INestApplication = moduleFixture.createNestApplication();
  configureApp(app);
  await app.init();

  if (options.ollamaMock) {
    const ollamaService = app.get(OllamaService);
    Object.assign(ollamaService, options.ollamaMock);
  }

  const dbService = app.get(DatabaseService);
  const db = dbService.getDb();

  const request = supertest(app.getHttpServer());

  return {
    app,
    db,
    request,
    async close() {
      await app.close();
    },
  };
}
