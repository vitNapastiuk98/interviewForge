import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { ProgressService } from './progress.service.js';

@Controller('api')
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Get('dashboard')
  getDashboard() {
    return this.progressService.getDashboard();
  }

  @Get('history')
  getHistory(
    @Query('topicId') topicId?: string,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    // Validate page parameter
    let pageNum = 1;
    if (page !== undefined) {
      if (page === '' || page.includes('&') || Array.isArray(page) || /[eE]/.test(page)) {
        throw new BadRequestException('Invalid page parameter');
      }
      pageNum = Number(page);
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > Number.MAX_SAFE_INTEGER) {
        throw new BadRequestException('Page must be a positive integer');
      }
    }

    // Validate pageSize parameter
    let pageSizeNum = 100;
    if (pageSize !== undefined) {
      pageSizeNum = Number(pageSize);
      if (!Number.isInteger(pageSizeNum) || pageSizeNum < 1 || pageSizeNum > 100) {
        throw new BadRequestException('Page size must be an integer between 1 and 100');
      }
    }

    return this.progressService.getHistory({
      topicId: topicId || undefined,
      type: type as any || undefined,
      from: from || undefined,
      to: to || undefined,
      page: pageNum,
      pageSize: pageSizeNum,
    });
  }

  @Get('review')
  getReview() {
    return this.progressService.getReview();
  }
}
