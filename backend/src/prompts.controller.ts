import { Controller, Get, Put, Delete, Param, Body, BadRequestException, HttpCode } from '@nestjs/common';
import { PromptService } from './prompt/prompt.service.js';

@Controller('api/prompts')
export class PromptsController {
  constructor(private promptService: PromptService) {}

  @Get()
  listPrompts() {
    return this.promptService.listTemplates();
  }

  @Put(':key')
  saveTemplate(@Param('key') key: string, @Body() body: { template: string }) {
    try {
      this.promptService.validateOverride(key, body.template);
      this.promptService.saveTemplate(key, body.template);
      return { success: true };
    } catch (error) {
      throw new BadRequestException({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  @Delete(':key')
  @HttpCode(204)
  resetTemplate(@Param('key') key: string) {
    this.promptService.deleteTemplate(key);
  }
}
