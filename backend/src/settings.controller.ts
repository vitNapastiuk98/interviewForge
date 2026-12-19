import { Controller, Get, Put, Body, BadRequestException } from '@nestjs/common';
import { DatabaseService } from './database/database.service.js';
import { localOllamaUrl } from './config/config.utils.js';
import { DEFAULT_SETTINGS } from './shared/contracts.js';

@Controller('api/settings')
export class SettingsController {
  constructor(private databaseService: DatabaseService) {}

  @Get()
  getSettings() {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('settings') as { value: string } | undefined;
    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  @Put()
  saveSettings(@Body() settings: any) {
    if (settings.baseUrl) {
      try {
        localOllamaUrl(settings.baseUrl);
      } catch {
        throw new BadRequestException({ error: 'Invalid baseUrl' });
      }
    }

    const db = this.databaseService.getDb();
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
      'settings',
      JSON.stringify(settings)
    );
    return settings;
  }
}
