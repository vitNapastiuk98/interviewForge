import { Controller, Get, Header, OnModuleDestroy, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ActivityService } from './activity.service.js';

@Controller('api/activity')
export class ActivityController implements OnModuleDestroy {
  private readonly responses = new Set<Response>();

  constructor(private readonly activity: ActivityService) {}

  @Get()
  history() {
    return { events: this.activity.history() };
  }

  @Get('events')
  @Header('Content-Type', 'text/event-stream')
  @Header('Cache-Control', 'no-cache')
  @Header('Connection', 'keep-alive')
  events(@Req() req: Request, @Res() res: Response) {
    res.flushHeaders?.();
    res.write(': connected\n\n');
    this.responses.add(res);
    const send = (event: unknown) => {
      if (res.writableEnded) return;
      const kind = (event as { kind?: string }).kind ?? 'message';
      res.write(`event: ${kind}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    for (const event of this.activity.history()) send(event);
    const unsubscribe = this.activity.subscribe(send);
    req.on('close', () => {
      this.responses.delete(res);
      unsubscribe();
      if (!res.writableEnded) res.end();
    });
  }

  onModuleDestroy() {
    for (const res of this.responses) {
      if (!res.writableEnded) res.end();
    }
    this.responses.clear();
  }
}
