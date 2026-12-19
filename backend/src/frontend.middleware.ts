import { Injectable, NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { existsSync, statSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import { frontendDistDir } from './paths.js';

@Injectable()
export class FrontendMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const pathname = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/api' || pathname.startsWith('/api/')) return next();
    const root = resolve(frontendDistDir);
    const candidate = resolve(root, `.${normalize(pathname)}`);
    const file = candidate.startsWith(root + sep) && existsSync(candidate) && statSync(candidate).isFile()
      ? candidate
      : join(root, 'index.html');
    res.sendFile(file, (error) => {
      if (error) next();
    });
  }
}
