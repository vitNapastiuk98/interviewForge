import { DEFAULT_SETTINGS } from "../shared/contracts.js";

export function localOllamaUrl(baseUrl?: string): string {
  const url = baseUrl ?? DEFAULT_SETTINGS.baseUrl;
  try {
    const parsed = new URL(url);
    
    if (parsed.protocol === 'https:') {
      throw new Error('HTTPS URLs are not allowed');
    }
    
    if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== '[::1]') {
      throw new Error('Only localhost URLs are allowed');
    }
    
    if (parsed.username || parsed.password) {
      throw new Error('Credentials are not allowed');
    }
    
    if (parsed.pathname !== '/' && parsed.pathname !== '') {
      throw new Error('Paths are not allowed');
    }
    
    if (parsed.search) {
      throw new Error('Query parameters are not allowed');
    }
    
    return parsed.toString().replace(/\/$/, '');
  } catch (error) {
    if (error instanceof Error && error.message !== 'Invalid URL') {
      throw error;
    }
    return DEFAULT_SETTINGS.baseUrl;
  }
}

export function localModelReference(model: string): string {
  return model.endsWith(':local') ? model : `${model}:local`;
}
