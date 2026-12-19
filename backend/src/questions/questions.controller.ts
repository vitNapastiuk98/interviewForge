import { Controller, Get, Post, Param, Body, Query, HttpCode, Header, Res } from '@nestjs/common';
import { QuestionsService } from './questions.service.js';
import type { GenerateInput, EvaluateInput } from "../shared/contracts.js";
import { EvaluateInputSchema } from "../shared/contracts.js";
import type { Response } from 'express';

@Controller('api/questions')
export class QuestionsController {
  constructor(private readonly questionsService: QuestionsService) {}

  @Get()
  async findAll(@Query('topicId') topicId?: string, @Query('type') type?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.questionsService.findAll({ topicId, type, from, to });
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.questionsService.findOne(id);
  }

  @Get(':id/attempts')
  async findAttempts(@Param('id') id: string) {
    return this.questionsService.findAttempts(id);
  }

  @Post('generate')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  generate(@Body() input: GenerateInput, @Res() res: Response) {
    return this.handleSSE(this.questionsService.generate(input), res);
  }

  @Post(':id/evaluate')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  evaluate(@Param('id') id: string, @Body() input: EvaluateInput, @Res() res: Response) {
    return this.handleSSE(this.questionsService.evaluate(id, EvaluateInputSchema.parse(input)), res);
  }

  @Post(':id/hint')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  hint(@Param('id') id: string, @Body() input: { hintCount: number }, @Res() res: Response) {
    return this.handleSSE(this.questionsService.hint(id, input.hintCount), res);
  }

  @Post(':id/follow-up')
  @HttpCode(200)
  @Header('Content-Type', 'text/event-stream')
  followUp(@Param('id') id: string, @Res() res: Response) {
    return this.handleSSE(this.questionsService.followUp(id), res);
  }

  private async handleSSE(generator: AsyncGenerator<string>, res: Response) {
    try {
      for await (const chunk of generator) {
        res.write(chunk);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(500);
      res.end();
    }
  }
}
