import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  const password = process.env.APP_DB_PASSWORD;
  if (!url || !password) throw new Error('MIGRATION_DATABASE_URL and APP_DB_PASSWORD are required');
  const literal = `'${password.replace(/'/g, "''")}'`;
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const rows = await db.$queryRaw<unknown[]>`SELECT 1 FROM pg_roles WHERE rolname = 'app'`;
    await db.$executeRawUnsafe(`${rows.length ? 'ALTER' : 'CREATE'} ROLE app LOGIN PASSWORD ${literal}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
