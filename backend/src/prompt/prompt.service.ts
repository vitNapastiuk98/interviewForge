import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { PROMPT_DEFINITIONS } from '../prompts/definition.js';

@Injectable()
export class PromptService {
  constructor(private databaseService: DatabaseService) {}

  render(name: string, slots: Record<string, any>): string {
    const definition = PROMPT_DEFINITIONS.find(d => d.key === name);
    if (!definition) throw new Error(`Unknown prompt template: ${name}`);
    const slotNames = definition.slots.map(s => s.name);
    const missing = slotNames.filter(slot => !(slot in slots));
    if (missing.length > 0) throw new Error(`missing slots [${missing.join(', ')}]`);
    const unknown = Object.keys(slots).filter(slot => !slotNames.includes(slot));
    if (unknown.length > 0) throw new Error(`Unknown slots: [${unknown.join(', ')}]`);
    const template = this.storedTemplate(name) ?? definition.defaultTemplate;
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => (key in slots ? String(slots[key]) : match));
  }

  listTemplates(): Array<{ key: string; description: string; template: string; slots: Array<{ name: string }> }> {
    const db = this.databaseService.getDb();
    const rows = db.prepare('SELECT key, template FROM prompt_overrides').all() as Array<{ key: string; template: string }>;
    const overrides = new Map(rows.map((row) => [row.key, row.template]));
    return PROMPT_DEFINITIONS.map(def => ({
      key: def.key,
      description: def.description,
      template: overrides.get(def.key) ?? def.defaultTemplate,
      slots: def.slots,
    }));
  }

  private storedTemplate(key: string): string | undefined {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT template FROM prompt_overrides WHERE key = ?').get(key) as { template: string } | undefined;
    return row?.template;
  }

  validateOverride(key: string, template: string): void {
    const definition = PROMPT_DEFINITIONS.find(d => d.key === key);
    if (!definition) throw new Error(`Unknown prompt template: ${key}`);

    const slotNames = definition.slots.map(s => s.name);
    const templateSlots = [...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);

    const missingSlots = slotNames.filter((name) => !templateSlots.includes(name));
    if (missingSlots.length > 0) throw new Error(`missing slots [${missingSlots.join(', ')}]`);

    const unknownSlots = templateSlots.filter((name) => !slotNames.includes(name));
    if (unknownSlots.length > 0) throw new Error(`Unknown slots: [${unknownSlots.join(', ')}]`);
  }

  saveTemplate(key: string, template: string): void {
    this.validateOverride(key, template);
    const db = this.databaseService.getDb();
    db.prepare('INSERT OR REPLACE INTO prompt_overrides (key, template) VALUES (?, ?)').run(key, template);
  }

  deleteTemplate(key: string): void {
    const db = this.databaseService.getDb();
    db.prepare('DELETE FROM prompt_overrides WHERE key = ?').run(key);
  }
}
