import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;

    let status = 500;
    let message = 'Request failed';
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const fields = body as { message?: unknown; error?: unknown };
        if (Array.isArray(fields.message)) message = fields.message.join('; ');
        else if (typeof fields.message === 'string') message = fields.message;
        else if (typeof fields.error === 'string') message = fields.error;
        else message = exception.message;
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Error) {
      const candidate = (exception as Error & { status?: unknown }).status;
      status = typeof candidate === 'number' && candidate >= 400 && candidate < 600 ? candidate : 500;
      message = status >= 500 ? 'Internal server error' : exception.message;
    }

    if (status >= 500) console.error(exception);
    res.status(status).json({ error: message });
  }
}
