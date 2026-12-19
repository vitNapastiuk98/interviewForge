import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function findBackendDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, 'migrations'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('Could not find the backend migrations directory');
    dir = parent;
  }
}

export const backendDir = findBackendDir();
export const migrationsDir = join(backendDir, 'migrations');
export const defaultDataDir = join(dirname(backendDir), 'data');
export const frontendDistDir = join(dirname(backendDir), 'frontend', 'dist');
