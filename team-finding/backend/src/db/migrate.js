import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './index.js';

const schemaUrl = new URL('../../../database/schema.sql', import.meta.url);

export async function runMigration() {
  const sql = await readFile(schemaUrl, 'utf8');
  await pool.query(sql);
  console.log('Database migration completed successfully.');
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const entryPath = path.resolve(process.argv[1]);
  const currentPath = fileURLToPath(import.meta.url);
  if (process.platform === 'win32') {
    return entryPath.toLowerCase() === currentPath.toLowerCase();
  }
  return entryPath === currentPath;
}

if (isDirectRun()) {
  try {
    await runMigration();
  } catch (err) {
    console.error('Database migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
