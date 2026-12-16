import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FullConfig } from '@playwright/test';
import { demoEmails, type Role } from './support';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const desktopBin = '/Applications/Docker.app/Contents/Resources/bin';

function compose(...args: string[]) {
  execFileSync('docker', ['compose', '-p', 'storekeeper-e2e', ...args], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      PATH: existsSync(desktopBin) ? `${process.env.PATH}${delimiter}${desktopBin}` : process.env.PATH,
      WEB_PORT: process.env.E2E_WEB_PORT ?? '18080',
      DB_PORT: process.env.E2E_DB_PORT ?? '15433',
      REDIS_PORT: process.env.E2E_REDIS_PORT ?? '16379',
      MAILPIT_UI_PORT: process.env.E2E_MAILPIT_UI_PORT ?? '18025',
      MAILPIT_SMTP_PORT: process.env.E2E_MAILPIT_SMTP_PORT ?? '11025',
      DEMO_MODE: 'true',
      DEMO_EMAIL_DOMAIN: 'storekeeper.local',
    },
  });
}

function down() {
  if (!process.env.E2E_KEEP) compose('down', '-v', '--remove-orphans');
}

async function waitUntilReady(baseURL: string) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const ok = await fetch(`${baseURL}/api/health/ready`).then((r) => r.ok, () => false);
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Stack at ${baseURL} did not become ready`);
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url} -> ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  try {
    compose('up', '-d', '--build', 'web', 'worker');
    await waitUntilReady(baseURL);
    const accounts = await json<{ email: string; role: string }[]>(`${baseURL}/api/auth/demo-accounts`);
    const admin = accounts.find((a) => a.role === 'ADMIN');
    if (!admin) throw new Error('No ADMIN among demo accounts');
    const emails: Record<Role, string> = { ...demoEmails, ADMIN: admin.email };
    const tokens: Record<string, string> = {};
    for (const [role, email] of Object.entries(emails)) {
      const result = await json<{ accessToken: string }>(`${baseURL}/api/auth/demo-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      tokens[role] = result.accessToken;
    }
    process.env.E2E_TOKENS = JSON.stringify(tokens);
  } catch (error) {
    down();
    throw error;
  }
  return down;
}
