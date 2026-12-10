import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@clickhouse/client';

export interface ClickHouseMigrateResult {
  applied: string[];
  skipped: string[];
}

export async function runClickHouseMigrations(options?: {
  url?: string;
  database?: string;
  username?: string;
  password?: string;
}): Promise<ClickHouseMigrateResult> {
  const url = options?.url ?? process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123';
  const database = options?.database ?? process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics';
  const username = options?.username ?? process.env.CLICKHOUSE_USER ?? 'default';
  const password = options?.password ?? process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev';

  // Ensure database exists using default connection first
  const bootstrapClient = createClient({ url, username, password });
  try {
    await bootstrapClient.command({
      query: `CREATE DATABASE IF NOT EXISTS ${database}`,
    });
  } finally {
    await bootstrapClient.close();
  }

  const client = createClient({ url, database, username, password });
  try {
    await client.command({
      query: `
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version String,
          applied_at DateTime64(3, 'UTC') DEFAULT now64(3)
        ) ENGINE = MergeTree()
        ORDER BY version
      `,
    });

    const appliedRes = await client.query({
      query: 'SELECT version FROM schema_migrations',
      format: 'JSONEachRow',
    });
    const appliedRows = await appliedRes.json<{ version: string }>();
    const appliedSet = new Set(appliedRows.map((r) => r.version));

    const migrationsDir = path.resolve(process.cwd(), 'db/clickhouse/migrations');
    const files = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      if (appliedSet.has(file)) {
        skipped.push(file);
        continue;
      }
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      const statements = sql
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const stmt of statements) {
        await client.command({ query: stmt });
      }

      await client.insert({
        table: 'schema_migrations',
        values: [{ version: file }],
        format: 'JSONEachRow',
      });
      applied.push(file);
    }

    return { applied, skipped };
  } finally {
    await client.close();
  }
}
