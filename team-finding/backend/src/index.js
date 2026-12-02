import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db/index.js';
import authRouter from './routes/auth.js';
import profilesRouter from './routes/profiles.js';
import projectsRouter from './routes/projects.js';
import applicationsRouter from './routes/applications.js';
import recommendationsRouter from './routes/recommendations.js';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/profiles', profilesRouter);
app.use('/api/projects', projectsRouter);
app.use('/api', applicationsRouter);
app.use('/api', recommendationsRouter);

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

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
  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

export { app };
export default app;
