import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    appDatabaseUrl: string;
    ownerDatabaseUrl: string;
    redisUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const [db, redis] = await Promise.all([
    new GenericContainer('postgres:16-alpine')
      .withEnvironment({ POSTGRES_USER: 'owner', POSTGRES_PASSWORD: 'owner', POSTGRES_DB: 'storekeeper' })
      .withExposedPorts(5432)
      .withCommand(['postgres', '-c', 'fsync=off', '-c', 'max_connections=200'])
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
      .start(),
    new GenericContainer('redis:7-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  const address = `${db.getHost()}:${db.getMappedPort(5432)}/storekeeper`;
  const owner = `postgresql://owner:owner@${address}`;
  const env = { ...process.env, MIGRATION_DATABASE_URL: owner, APP_DB_PASSWORD: 'app', DATABASE_URL: owner };
  const cwd = resolve(__dirname, '..');
  execFileSync('./node_modules/.bin/tsx', ['prisma/ensure-role.ts'], { cwd, env, stdio: 'pipe' });
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], { cwd, env, stdio: 'pipe' });

  project.provide('ownerDatabaseUrl', owner);
  project.provide('appDatabaseUrl', `postgresql://app:app@${address}?connection_limit=25`);
  project.provide('redisUrl', `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`);

  return async () => {
    await Promise.all([db.stop(), redis.stop()]);
  };
}
