import { Logger } from '@nestjs/common';
import { loadEnv } from './config/env';
import { createApp } from './app/create-app';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await createApp();
  await app.listen(env.PORT, '0.0.0.0');
  new Logger('bootstrap').log(`API listening on :${env.PORT}, docs at /api/docs`);
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
