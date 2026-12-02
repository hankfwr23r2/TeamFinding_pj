import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

function isLocalDatabase(connectionString) {
  if (!connectionString) return true;
  try {
    const { hostname } = new URL(connectionString);
    const host = hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  }
}

const connectionString = process.env.DATABASE_URL;

export const pool = new Pool({
  connectionString,
  ssl: isLocalDatabase(connectionString) ? false : { rejectUnauthorized: false },
});
