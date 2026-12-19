import { Injectable, NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';

function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const host = req.headers.host?.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      res.status(403).json({ error: 'Invalid host' });
      return;
    }

    const origin = req.headers.origin;
    if (origin && !isLocalOrigin(origin)) {
      res.status(403).json({ error: 'Invalid origin' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const customHeader = req.headers['x-interviewforge'];
      if (!customHeader) {
        res.status(403).json({ error: 'Missing custom header' });
        return;
      }
    }

    next();
  }
}
