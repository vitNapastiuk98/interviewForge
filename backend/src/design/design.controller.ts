import { Controller, Get, Post, Param, Body, Header, HttpCode, Res } from '@nestjs/common';
import { DesignService } from './design.service.js';
import type { Response } from 'express';

@Controller('api/design')
export class DesignController {
  constructor(private readonly designService: DesignService) {}

  @Get('scenarios')
  getScenarios() {
    return this.designService.getScenarios();
  }

  @Post('scenarios/generate')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  generateScenario(@Body() body: { focus?: string }) {
    return this.designService.generateScenario(body.focus ?? '');
  }

  @Get('sessions')
  getSessions() {
    return this.designService.getSessions();
  }

  @Post('sessions')
  createSession(@Body() body: { title: string; brief: string }) {
    return this.designService.createSession(body);
  }

  @Get('sessions/:id')
  getSession(@Param('id') id: string) {
    return this.designService.getSession(id);
  }

  @Post('sessions/:id/drafts')
  createDraft(@Param('id') id: string, @Body() body: { content: string }) {
    return this.designService.createDraft(id, body.content);
  }

  @Post('sessions/:id/messages')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  submitMessage(@Param('id') id: string, @Body() body: { content?: string; retryId?: string }, @Res({ passthrough: true }) res: Response) {
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abort.abort(new Error('Client disconnected'));
    });
    return this.designService.submitMessage(id, body, abort.signal);
  }
}
