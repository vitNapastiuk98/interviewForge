import { Controller, Get, Post, Patch, Delete, Param, Body, BadRequestException, HttpCode } from '@nestjs/common';
import { CvService } from './cv.service.js';
import { CvDocumentInputSchema, type CvDocumentInput } from '../shared/contracts.js';

@Controller('api/cv')
export class CvController {
  constructor(private readonly cvService: CvService) {}

  @Get()
  findAll() {
    return this.cvService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.cvService.findOne(id);
  }

  @Post()
  create(@Body() input: CvDocumentInput) {
    const parsed = CvDocumentInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException({ error: `${issue.path.join('.') || 'input'}: ${issue.message}` });
    }
    return this.cvService.create(parsed.data);
  }

  @Post(':id/generate')
  @HttpCode(202)
  async generate(@Param('id') id: string, @Body() body: { model?: string }) {
    const model = typeof body?.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
    return this.cvService.startGeneration(id, model);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: {
    title?: string;
    content?: string;
    successful?: boolean;
    feedback?: string;
    revisionNotes?: string;
    jobDescription?: string;
    userInput?: string;
  }) {
    return this.cvService.update(id, body ?? {});
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    this.cvService.remove(id);
  }
}
