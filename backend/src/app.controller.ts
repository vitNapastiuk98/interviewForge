import { Controller, Get, Post, Res, Header, HttpCode } from '@nestjs/common';
import { AppService } from './app.service.js';
import { OllamaService } from './ollama/ollama.service.js';
import { DatabaseService } from './database/database.service.js';
import { DEFAULT_SETTINGS, type Settings } from './shared/contracts.js';
import type { Response } from 'express';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly ollamaService: OllamaService,
    private readonly databaseService: DatabaseService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('api/health')
  health(@Res({ passthrough: true }) res: Response) {
    res.status(200);
    return { ok: true };
  }

  @Post('api/test')
  @HttpCode(200)
  test() {
    return { ok: true };
  }

  @Get('api/models')
  async models() {
    const settings = this.readSettings();
    try {
      const models = await this.ollamaService.models(settings);
      return { models };
    } catch {
      return { models: [] };
    }
  }

  @Get('api/doctor')
  async doctor() {
    const settings = this.readSettings();
    const model = settings.model;
    const installCommand = `ollama pull ${model}`;
    try {
      const models = await this.ollamaService.models(settings);
      return { reachable: true, modelInstalled: models.some((item) => item.name === model), model, models, installCommand };
    } catch (error) {
      return {
        reachable: false,
        modelInstalled: false,
        model,
        models: [],
        installCommand,
        error: error instanceof Error ? error.message : 'Ollama is unreachable.',
      };
    }
  }

  private readSettings(): Settings {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('settings') as { value: string } | undefined;
    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  @Post('api/stream')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  async stream() {
    const events = [
      { event: 'token', data: { text: 'test' } },
      { event: 'result', data: { result: 'test result' } },
      { event: 'done', data: {} },
    ];
    return events.map(e => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('');
  }

  @Post('api/failure')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  async failure() {
    return `event: error\ndata: ${JSON.stringify({ error: 'Test failure' })}\n\nevent: done\ndata: ${JSON.stringify({})}\n\n`;
  }
}
