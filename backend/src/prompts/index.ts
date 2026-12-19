import { PROMPT_DEFINITIONS, PROMPT_KEYS, type PromptDefinition } from './definition.js';

export { PROMPT_DEFINITIONS, PROMPT_KEYS };

const promptMap = new Map(PROMPT_DEFINITIONS.map((d) => [d.key, d]));

export function getPromptDefinition(key: string): PromptDefinition | undefined {
  return promptMap.get(key);
}

export function listPromptTemplates(): PromptDefinition[] {
  return PROMPT_DEFINITIONS;
}

export function renderPrompt(key: string, values: Record<string, string>, override?: string): string {
  const definition = getPromptDefinition(key);
  if (!definition) throw new Error(`Unknown prompt template: ${key}`);

  const template = override ?? definition.defaultTemplate;
  const slotNames = definition.slots.map(s => s.name);
  
  if (override) {
    const templateSlots = [...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
    const missingSlots = slotNames.filter((name) => !templateSlots.includes(name));
    if (missingSlots.length > 0) {
      throw new Error(`missing slots [${missingSlots.join(', ')}]`);
    }
  }
  
  const missingSlots = slotNames.filter((name) => !(name in values));
  if (missingSlots.length > 0) {
    throw new Error(`missing slots [${missingSlots.join(', ')}]`);
  }

  const unknownSlots = Object.keys(values).filter((name) => !slotNames.includes(name));
  if (unknownSlots.length > 0) {
    throw new Error(`Unknown slots: [${unknownSlots.join(', ')}]`);
  }

  return template.replace(/\{\{(\w+)\}\}/g, (match, slotName) => {
    return slotName in values ? values[slotName] : match;
  });
}

export function validatePromptOverride(key: string, template: string): void {
  const definition = getPromptDefinition(key);
  if (!definition) throw new Error(`Unknown prompt template: ${key}`);

  const slotNames = definition.slots.map(s => s.name);
  const templateSlots = [...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);

  const missingSlots = slotNames.filter((name) => !templateSlots.includes(name));
  if (missingSlots.length > 0) throw new Error(`missing slots [${missingSlots.join(', ')}]`);

  const unknownSlots = templateSlots.filter((name) => !slotNames.includes(name));
  if (unknownSlots.length > 0) throw new Error(`Unknown slots: [${unknownSlots.join(', ')}]`);
}
