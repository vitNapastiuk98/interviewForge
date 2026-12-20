import { Controller, Get, Header, HttpCode, OnModuleDestroy, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JobsService } from './jobs.service.js';

@Controller('api/jobs')
export class JobsController implements OnModuleDestroy {
  private readonly responses = new Set<Response>();

  constructor(private readonly jobs: JobsService) {}

  @Get()
  list(
    @Query('kind') kind?: string,
    @Query('targetId') targetId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit === undefined ? undefined : Number(limit);
    return this.jobs.list({
      kind: kind || undefined,
      targetId: targetId || undefined,
      status: status || undefined,
      limit: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
    });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.jobs.get(id);
  }

  @Get(':id/events')
  @Header('Content-Type', 'text/event-stream')
  @Header('Cache-Control', 'no-cache')
  @Header('Connection', 'keep-alive')
  async events(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.jobs.get(id);
    res.flushHeaders?.();
    res.write(': connected\n\n');
    this.responses.add(res);
    req.on('close', () => {
      this.responses.delete(res);
    });
    try {
      for await (const chunk of this.jobs.events(id)) {
        if (res.writableEnded) break;
        res.write(chunk);
      }
    } catch (error) {
      if (!res.writableEnded) {
        res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', requestId: 'job', attempt: 1, payload: { error: error instanceof Error ? error.message : 'Job stream failed' } })}\n\n`);
      }
    }
    this.responses.delete(res);
    if (!res.writableEnded) res.end();
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id') id: string) {
    return this.jobs.cancel(id);
  }

  onModuleDestroy() {
    for (const res of this.responses) {
      if (!res.writableEnded) res.end();
    }
    this.responses.clear();
  }
}
