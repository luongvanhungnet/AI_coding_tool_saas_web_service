import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, loadLocalEnvFile } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const envVars = loadLocalEnvFile(rootEnvPath);

const PORT = Number(process.env.SERVER_PORT || 4310);
const HOST = process.env.SERVER_HOST || '127.0.0.1';
const DATA_DIR = path.resolve(__dirname, '../data');

const { app } = await createServer({
  dataDir: DATA_DIR,
  demoDatabaseUrl: process.env.DEMO_DATABASE_URL || envVars.DEMO_DATABASE_URL || process.env.DATABASE_URL || envVars.DATABASE_URL,
  envApiKey: process.env.DEEPSEEK_API_KEY || envVars.DEEPSEEK_API_KEY || '',
  envBaseUrl: process.env.DEEPSEEK_BASE_URL || envVars.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
  envModel: process.env.DEEPSEEK_MODEL || envVars.DEEPSEEK_MODEL || 'deepseek-chat',
});

await app.listen({ port: PORT, host: HOST });
console.log(`TemplateForge API server listening on http://${HOST}:${PORT}`);
