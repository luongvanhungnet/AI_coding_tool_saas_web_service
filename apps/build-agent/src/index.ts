import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuildAgent } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../.agent-data');
const WORKSPACES_DIR = path.resolve(__dirname, '../workspaces');
const MONOREPO_NM = path.resolve(__dirname, '../../../node_modules');

const PORT = Number(process.env.AGENT_PORT || 4321);
const HOST = '127.0.0.1'; // Loopback only by default for security

const { app, pairingToken } = await createBuildAgent({
  dataDir: DATA_DIR,
  rotatePairingToken: process.argv.includes("--rotate-pairing-token"),
  workspacesDir: WORKSPACES_DIR,
  monorepoNodeModules: MONOREPO_NM,
});

await app.listen({ port: PORT, host: HOST });
console.log(`TemplateForge Local Build Agent listening on http://${HOST}:${PORT}`);
console.log(`Pairing Token (enter in Studio -> Publish): ${pairingToken}`);
