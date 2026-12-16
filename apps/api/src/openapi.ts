import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildOpenApi, createApp } from './app/create-app';

async function main(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
  process.env.JWT_SECRET ??= 'openapi-generation-only-secret';
  const app = await createApp();
  writeFileSync(resolve(__dirname, '../openapi.json'), JSON.stringify(buildOpenApi(app), null, 2));
  await app.close();
}

void main();
