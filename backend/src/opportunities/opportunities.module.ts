import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ApplicationsModule } from '../applications/applications.module.js';
import { CvModule } from '../cv/cv.module.js';
import { OpportunitiesController } from './opportunities.controller.js';
import { OpportunitiesService } from './opportunities.service.js';

@Module({
  imports: [DatabaseModule, ApplicationsModule, CvModule],
  controllers: [OpportunitiesController],
  providers: [OpportunitiesService],
  exports: [OpportunitiesService],
})
export class OpportunitiesModule {}
