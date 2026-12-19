import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  const port = process.env.PORT || 3000;
  try {
    await app.listen(port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Stop the old process with: lsof -ti:${port} | xargs kill. Or run with another port, for example: PORT=${Number(port) + 1} pnpm dev`);
      await app.close();
      process.exit(1);
    }
    throw error;
  }
}
await bootstrap();
