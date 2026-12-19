export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  
  if (trimmed.length > MAX_RESPONSE_BYTES) {
    throw new Error('Response too large to parse');
  }
  
  try {
    return JSON.parse(trimmed);
  } catch {
    if (trimmed.length > 10000 && !trimmed.includes('}') && !trimmed.includes(']')) {
      throw new Error('JSON response is incomplete');
    }
  }
  
  const jsonMatch = trimmed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[0]);
    } catch {}
  }
  
  const lines = trimmed.split('\n');
  for (const line of lines) {
    const lineTrimmed = line.trim();
    if (lineTrimmed.startsWith('{') || lineTrimmed.startsWith('[')) {
      try {
        return JSON.parse(lineTrimmed);
      } catch {
        continue;
      }
    }
  }
  
  throw new Error('Could not extract JSON from response');
}
