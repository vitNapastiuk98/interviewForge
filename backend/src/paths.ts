import { existsSync, mkdirSync, renameSync } from 'node:fs';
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

export function databasePath(dataDir: string): string {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const filename = join(dataDir, 'careerforge.sqlite');
  const legacy = join(dataDir, 'interviewforge.sqlite');
  if (!existsSync(filename) && existsSync(legacy)) {
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(legacy + suffix)) renameSync(legacy + suffix, filename + suffix);
    }
  }
  return filename;
}
