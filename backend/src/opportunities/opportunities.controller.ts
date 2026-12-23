import { Controller, Get, Post, Patch, Delete, Param, Query, Body, BadRequestException, HttpCode } from '@nestjs/common';
import type { ZodError } from 'zod';
import { OpportunitiesService } from './opportunities.service.js';
import {
  JobApplicationTrackSchema,
  JobApplicationUpdateSchema,
  JobSearchCriteriaSchema,
  JobSearchQuerySchema,
  SavedJobSearchInputSchema,
  SavedJobSearchUpdateSchema,
  type JobSearchCriteria,
} from '../shared/contracts.js';

function firstIssue(error: ZodError): string {
  const issue = error.issues[0];
  return `${issue.path.join('.') || 'input'}: ${issue.message}`;
}

function queryValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

@Controller('api/opportunities')
export class OpportunitiesController {
  constructor(private readonly opportunitiesService: OpportunitiesService) {}

  @Get()
  search(@Query() raw: Record<string, string | string[] | undefined>) {
    const query = raw ?? {};
    const parsed = JobSearchQuerySchema.safeParse({
      q: queryValue(query.q) ?? '',
      remoteOnly: queryValue(query.remoteOnly) === 'true' || queryValue(query.remoteOnly) === '1',
      workFrom: queryValue(query.workFrom) ?? 'any',
      postedWithinDays: queryValue(query.postedWithinDays) ? Number(queryValue(query.postedWithinDays)) : null,
      source: queryValue(query.source) ?? '',
      sort: queryValue(query.sort) ?? 'newest',
      page: queryValue(query.page) ? Number(queryValue(query.page)) : 1,
      pageSize: queryValue(query.pageSize) ? Number(queryValue(query.pageSize)) : 10,
    });
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.search(parsed.data);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() body: Partial<JobSearchCriteria> | undefined) {
    const parsed = JobSearchCriteriaSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.refresh(parsed.data);
  }

  @Get('saved-searches')
  listSavedSearches() {
    return this.opportunitiesService.listSavedSearches();
  }

  @Post('saved-searches')
  createSavedSearch(@Body() body: unknown) {
    const parsed = SavedJobSearchInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.createSavedSearch(parsed.data);
  }

  @Patch('saved-searches/:id')
  updateSavedSearch(@Param('id') id: string, @Body() body: unknown) {
    const parsed = SavedJobSearchUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.updateSavedSearch(id, parsed.data);
  }

  @Delete('saved-searches/:id')
  @HttpCode(204)
  deleteSavedSearch(@Param('id') id: string) {
    this.opportunitiesService.deleteSavedSearch(id);
  }

  @Post('saved-searches/:id/run')
  @HttpCode(200)
  runSavedSearch(@Param('id') id: string) {
    return this.opportunitiesService.runSavedSearch(id);
  }

  @Get('applications')
  listJobApplications() {
    return this.opportunitiesService.listJobApplications();
  }

  @Post('applications')
  trackJobApplication(@Body() body: unknown) {
    const parsed = JobApplicationTrackSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.trackJobApplication(parsed.data.jobListingId);
  }

  @Patch('applications/:id')
  updateJobApplication(@Param('id') id: string, @Body() body: unknown) {
    const parsed = JobApplicationUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: firstIssue(parsed.error) });
    return this.opportunitiesService.updateJobApplication(id, parsed.data);
  }

  @Get(':id')
  getListing(@Param('id') id: string) {
    return this.opportunitiesService.getListing(id);
  }

  @Post(':id/cover-letter')
  @HttpCode(202)
  prepareCoverLetter(@Param('id') id: string) {
    return this.opportunitiesService.prepareDocument(id, 'cover-letter');
  }

  @Post(':id/cv')
  @HttpCode(202)
  prepareCv(@Param('id') id: string) {
    return this.opportunitiesService.prepareDocument(id, 'cv');
  }
}
