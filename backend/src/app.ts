import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from './app.module.js';
import { DatabaseService } from './database/database.service.js';
import { ConfigService } from '@nestjs/config';
import { OllamaService } from './ollama/ollama.service.js';
import type { INestApplication } from '@nestjs/common';
import supertest from 'supertest';
import type Database from 'better-sqlite3';

export interface BuildAppOptions {
  dataDir?: string;
  staticDir?: string;
  fetch?: typeof globalThis.fetch;
}

export interface AppHandle {
  db: Database.Database;
  inject: (path: string, options?: { method?: string; payload?: any }) => Promise<{ json: () => any; status: number }>;
  post: (path: string, handler: (req: any, reply: any) => any) => void;
  listen: (options: { host: string; port: number }) => Promise<string>;
  close: () => Promise<void>;
  getHttpServer: () => any;
}

class MockOllamaService {
  private fetchFn: typeof globalThis.fetch;

  constructor(fetchFn?: typeof globalThis.fetch) {
    this.fetchFn = fetchFn || globalThis.fetch;
  }

  async chat(baseUrl: string, model: string, messages: any[], options?: any) {
    const response = await this.fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, options, stream: false }),
    });
    return response.json();
  }

  async *chatStream(baseUrl: string, model: string, messages: any[], options?: any) {
    const response = await this.fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, options, stream: true }),
    });
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value);
      for (const line of text.split('\n').filter(l => l.trim())) {
        try {
          yield JSON.parse(line);
        } catch {}
      }
    }
  }

  async listModels(baseUrl: string) {
    const response = await this.fetchFn(`${baseUrl}/api/tags`);
    return response.json();
  }
}

export async function buildApp(options: BuildAppOptions = {}): Promise<AppHandle> {
  const { dataDir, fetch: fetchOverride } = options;

  const moduleBuilder = Test.createTestingModule({
    imports: [AppModule],
  });

  if (dataDir) {
    moduleBuilder.overrideProvider(ConfigService).useValue({
      get: (key: string, defaultValue?: any) => {
        if (key === 'DATA_DIR') return dataDir;
        if (key === 'PORT') return process.env.PORT || 3000;
        return defaultValue;
      },
    });
  }

  if (fetchOverride) {
    moduleBuilder.overrideProvider(OllamaService).useValue(new MockOllamaService(fetchOverride));
  }

  const moduleFixture: TestingModule = await moduleBuilder.compile();
  const app: INestApplication = moduleFixture.createNestApplication();
  await app.init();

  const databaseService = app.get(DatabaseService);
  const db = databaseService.getDb();
  const server = app.getHttpServer();
  const request = supertest(server);

  const routes: Map<string, (req: any, reply: any) => any> = new Map();

  return {
    db,
    inject: async (path: string, injectOptions?: { method?: string; payload?: any }) => {
      const method = (injectOptions?.method || 'GET').toLowerCase();
      let req: supertest.Test;

      if (method === 'post') {
        req = request.post(path).send(injectOptions?.payload);
      } else if (method === 'put') {
        req = request.put(path).send(injectOptions?.payload);
      } else if (method === 'delete') {
        req = request.delete(path);
      } else {
        req = request.get(path);
      }

      const response = await req;
      return {
        json: () => response.body,
        status: response.status,
      };
    },
    post: (path: string, handler: (req: any, reply: any) => any) => {
      routes.set(path, handler);
    },
    listen: async (listenOptions: { host: string; port: number }) => {
      await app.listen(listenOptions.port, listenOptions.host);
      const address = app.getHttpServer().address();
      const port = typeof address === 'object' && address ? address.port : listenOptions.port;
      return `http://${listenOptions.host}:${port}`;
    },
    close: async () => {
      await app.close();
    },
    getHttpServer: () => server,
  };
}
