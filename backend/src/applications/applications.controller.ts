import { Controller, Get, Post, Patch, Param, Body, BadRequestException, HttpCode } from '@nestjs/common';
import { ApplicationsService } from './applications.service.js';
import { ApplicationInputSchema, type ApplicationInput } from '../shared/contracts.js';

@Controller('api/applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Get()
  async findAll() {
    return this.applicationsService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.applicationsService.findOne(id);
  }

  @Post()
  async create(@Body() input: ApplicationInput) {
    const parsed = ApplicationInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException({ error: `${issue.path.join('.') || 'input'}: ${issue.message}` });
    }
    return this.applicationsService.create(parsed.data);
  }

  @Post(':id/generate')
  @HttpCode(202)
  async generate(@Param('id') id: string, @Body() body: { model?: string }) {
    const model = typeof body?.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
    return this.applicationsService.startGeneration(id, model);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: {
    coverLetter?: string;
    successful?: boolean;
    feedback?: string;
    revisionNotes?: string;
    jobTitle?: string;
    company?: string;
    jobDescription?: string;
    userInput?: string;
  }) {
    return this.applicationsService.update(id, body ?? {});
  }
}
