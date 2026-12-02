import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Globe,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Square,
} from 'lucide-react';
import {
  generateBuildAgentFiles,
  generateFullStackZip,
  generateSourceZip,
} from '@templateforge/generator';
import { type Project, slugify, stripSecrets } from '@templateforge/core';
import { useStudioStore } from '../store/useStudioStore';
import { downloadBytes, sanitizeExportFilename } from '../utils/download';

export function buildPublishExportFilename(projectName: string, suffix: string, ext: string): string {
  const safeBase = sanitizeExportFilename(projectName);
  return sanitizeExportFilename(`${safeBase}-${suffix}`, ext);
}

export async function createPublishSourceZip(project: Project): Promise<{ filename: string; bytes: Uint8Array }> {
  const safeProject = stripSecrets(project);
  const bytes = await generateSourceZip(safeProject);
  return {
    filename: buildPublishExportFilename(safeProject.name, 'source', 'zip'),
    bytes,
  };
}

export async function createPublishFullStackZip(project: Project): Promise<{ filename: string; bytes: Uint8Array }> {
  const safeProject = stripSecrets(project);
  const bytes = await generateFullStackZip(safeProject);
  return {
    filename: buildPublishExportFilename(safeProject.name, 'fullstack', 'zip'),
    bytes,
  };
}

export async function preparePublishBuildPayload(project: Project): Promise<{
  projectId: string;
  files: Record<string, string>;
  distFilename: string;
}> {
  const safeProject = stripSecrets(project);
  const files = await generateBuildAgentFiles(safeProject);
  return {
    projectId: slugify(safeProject.name),
    files,
    distFilename: buildPublishExportFilename(safeProject.name, 'production-dist', 'zip'),
  };
}

const ANDROID_PERMISSIONS = [
  { id: 'android.permission.CAMERA', label: 'Camera (Receipt / Photo Capture)' },
  { id: 'android.permission.READ_EXTERNAL_STORAGE', label: 'Read Storage (File Picker)' },
  { id: 'android.permission.INTERNET', label: 'Internet (Optional Sync / Links)' },
];

export const PublishPanel: React.FC = () => {
  const { history, commitProjectUpdate, notify } = useStudioStore();
  const project = history.present;

  const [agentUrl, setAgentUrl] = useState('http://127.0.0.1:4321');
  const [pairingToken, setPairingToken] = useState('');
  const [envInfo, setEnvInfo] = useState<any>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [buildLogs, setBuildLogs] = useState<string[]>([]);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [buildInstructions, setBuildInstructions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Local hosting state
  const [hostPort, setHostPort] = useState(project.webPublishConfig.defaultPort || 4178);
  const [allowLan, setAllowLan] = useState(false);
  const [hostedSite, setHostedSite] = useState<any>(null);

  // Local-only signing credentials (NEVER persisted to project schema or sent to AI)
  const [keystorePath, setKeystorePath] = useState('');
  const [keystorePassword, setKeystorePassword] = useState('');
  const [keyAlias, setKeyAlias] = useState('');
  const [keyPassword, setKeyPassword] = useState('');

  const agentHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${pairingToken.trim()}`,
  });

  const handleCheckAgent = async () => {
    setAgentError(null);
    try {
      const resp = await fetch(`${agentUrl.replace(/\/+$/, '')}/api/env`, {
        headers: { Authorization: `Bearer ${pairingToken.trim()}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAgentError(data.error || `HTTP ${resp.status}`);
        return;
      }
      setEnvInfo(data);
      notify('Connected to Local Build Agent!', 'success');
    } catch (err) {
      setAgentError(
        `Could not connect to ${agentUrl}. Start the local build agent with "npm run dev:agent" and paste its pairing token.`,
      );
    }
  };

  const handleBuildProductionWebZip = async () => {
    setBusy(true);
    setBuildError(null);
    setBuildLogs(['Generating standalone Vite project...']);
    try {
      const { projectId, files, distFilename } = await preparePublishBuildPayload(project);
      const resp = await fetch(`${agentUrl.replace(/\/+$/, '')}/api/build/web/zip`, {
        method: 'POST',
        headers: agentHeaders(),
        body: JSON.stringify({ projectId, files }),
      });
      if (!resp.ok) {
        const err = await resp.json();
        setBuildError(err.error || 'Web production build failed.');
        setBuildLogs(err.logs || []);
        return;
      }
      const buf = new Uint8Array(await resp.arrayBuffer());
      downloadBytes(distFilename, buf);
      notify('Downloaded production website dist.zip!', 'success');
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Agent request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartLocalHosting = async () => {
    setBusy(true);
    setBuildError(null);
    try {
      const { projectId, files } = await preparePublishBuildPayload(project);
      const buildResp = await fetch(`${agentUrl.replace(/\/+$/, '')}/api/build/web`, {
        method: 'POST',
        headers: agentHeaders(),
        body: JSON.stringify({ projectId, files }),
      });
      const buildData = await buildResp.json();
      setBuildLogs(buildData.logs || []);
      if (!buildResp.ok || !buildData.ok) {
        setBuildError(buildData.error || 'Failed to build website.');
        return;
      }

      const hostResp = await fetch(`${agentUrl.replace(/\/+$/, '')}/api/host/start`, {
        method: 'POST',
        headers: agentHeaders(),
        body: JSON.stringify({
          projectId,
          port: hostPort,
          allowLan,
        }),
      });
      const hostData = await hostResp.json();
      if (!hostResp.ok || !hostData.ok) {
        setBuildError(hostData.error || 'Failed to start local server.');
        return;
      }
      setHostedSite(hostData.site);
      notify(`Local website live at ${hostData.site.urls[0]}`, 'success');
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Local hosting failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStopLocalHosting = async () => {
    try {
      await fetch(`${agentUrl.replace(/\/+$/, '')}/api/host/stop`, {
        method: 'POST',
        headers: agentHeaders(),
        body: JSON.stringify({ projectId: slugify(project.name) }),
      });
      setHostedSite(null);
      notify('Local hosting stopped.', 'info');
    } catch {
      // ignore
    }
  };

  const handleBuildAndroid = async (target: 'debug-apk' | 'release-apk' | 'aab') => {
    setBusy(true);
    setBuildError(null);
    setBuildInstructions([]);
    setBuildLogs([`Preparing Android ${target} build via Capacitor...`]);
    try {
      let projectId: string;
      let files: Record<string, string>;
      try {
        const payload = await preparePublishBuildPayload(project);
        projectId = payload.projectId;
        files = payload.files;
      } catch (genErr) {
        setBuildError(
          genErr instanceof Error
            ? `Failed to generate project files: ${genErr.message}`
            : 'Failed to generate project files for Android build.',
        );
        return;
      }

      let resp: Response;
      try {
        resp = await fetch(`${agentUrl.replace(/\/+$/, '')}/api/build/android`, {
          method: 'POST',
          headers: agentHeaders(),
          body: JSON.stringify({
            projectId,
            files,
            target,
            ...(target !== 'debug-apk' && keystorePath
              ? {
                  signing: {
                    keystorePath,
                    keystorePassword,
                    keyAlias,
                    keyPassword,
                  },
                }
              : {}),
          }),
        });
      } catch {
        setBuildError('Unable to reach Local Build Agent. Start it with "npm run dev:agent".');
        return;
      }

      const rawText = await resp.text();
      let data: any;
      try {
        data = JSON.parse(rawText);
      } catch {
        setBuildError(
          `Local Build Agent returned an invalid response (HTTP ${resp.status}): ${rawText.slice(0, 200) || 'empty body'}`,
        );
        return;
      }

      setBuildLogs(data.logs || []);
      setBuildInstructions(data.instructions || []);
      if (!resp.ok || !data.ok) {
        setBuildError(data.error || 'Android build could not complete.');
        return;
      }
      notify(`Android ${target} created at ${data.artifactPath}`, 'success');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        {/* Local Build Agent Pairing Card */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-400" /> Local Build & Hosting Agent
              </h2>
              <p className="text-xs text-slate-400">
                Runs on loopback 127.0.0.1 only. Builds production websites, local HTTP servers, and Android APKs/AABs on your computer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCheckAgent()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
            >
              <RefreshCw size={13} /> Connect & Check Environment
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Agent URL</span>
              <input
                type="text"
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Pairing Token (printed by npm run dev:agent)</span>
              <input
                type="password"
                placeholder="Paste pairing token..."
                value={pairingToken}
                onChange={(e) => setPairingToken(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
            </label>
          </div>

          {agentError && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200">
              {agentError}
            </div>
          )}

          {envInfo && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Node / npm</div>
                <div className="font-semibold text-white">
                  {envInfo.nodeVersion} / {envInfo.npmVersion || 'missing'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Java JDK</div>
                <div className={`font-semibold ${envInfo.java?.gradleCompatible ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {envInfo.java?.majorVersion ? `JDK ${envInfo.java.majorVersion}` : 'Missing'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Android SDK</div>
                <div className={`font-semibold ${envInfo.androidSdk?.found ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {envInfo.androidSdk?.found ? `${envInfo.androidSdk.platforms.length} platform(s)` : 'Missing'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Free Disk</div>
                <div className="font-semibold text-white">
                  {envInfo.disk?.freeMb ? `${Math.round(envInfo.disk.freeMb / 1024)} GB` : 'Unknown'}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Web Publishing: Static, Local, Full-Stack */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Globe size={15} className="text-sky-400" /> Static Web Export
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Export standalone Vite source or build production HTML/CSS/JS bundles for Netlify, Vercel, Cloudflare Pages, or GitHub Pages.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={async () => {
                  const { filename, bytes } = await createPublishSourceZip(project);
                  downloadBytes(filename, bytes);
                }}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
              >
                <Download size={13} /> Download Source ZIP
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBuildProductionWebZip()}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Download size={13} /> Build Production dist.zip
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Server size={15} className="text-emerald-400" /> Local Web Hosting
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Port</span>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={hostPort}
                    onChange={(e) => setHostPort(Number(e.target.value))}
                    className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-white"
                  />
                </label>
                <label className="flex items-center gap-1.5 pt-4 text-slate-300">
                  <input
                    type="checkbox"
                    checked={allowLan}
                    onChange={(e) => setAllowLan(e.target.checked)}
                  />
                  Allow LAN
                </label>
              </div>
              <p className="text-[11px] text-slate-500">
                Loopback-only by default. Public internet exposure requires router forwarding (blocked on CGNAT), HTTPS proxy, and uptime.
              </p>
              {hostedSite && (
                <div className="p-2 rounded bg-emerald-950/50 border border-emerald-700 text-[11px] text-emerald-200">
                  Running:{' '}
                  {hostedSite.urls.map((u: string) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" className="underline mr-2">
                      {u}
                    </a>
                  ))}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartLocalHosting()}
                className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                <Play size={13} /> Start Server
              </button>
              <button
                type="button"
                aria-label="Stop local server"
                title="Stop local server"
                onClick={() => void handleStopLocalHosting()}
                className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
              >
                <Square size={13} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">Full-Stack Hosting Bundle</h3>
              <p className="text-xs text-slate-400 mt-1">
                Includes the React frontend plus a standalone Fastify + SQLite sync server and deployment guide for VPS/cloud hosting.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const { filename, bytes } = await createPublishFullStackZip(project);
                downloadBytes(filename, bytes);
              }}
              className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
            >
              <Download size={13} /> Download Full-Stack ZIP
            </button>
          </div>
        </section>

        {/* Android Capacitor Packaging */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Smartphone size={16} className="text-green-400" /> Android APK & Google Play AAB (Capacitor)
            </h2>
            <p className="text-xs text-slate-400">
              Signing passwords are kept strictly in local memory for the build call and are never saved in project exports or sent to AI.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Android App Name</span>
              <input
                type="text"
                value={project.androidConfig.appName}
                onChange={(e) =>
                  commitProjectUpdate((d) => {
                    d.androidConfig.appName = e.target.value;
                  })
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Package ID</span>
              <input
                type="text"
                value={project.androidConfig.packageId}
                onChange={(e) =>
                  commitProjectUpdate((d) => {
                    d.androidConfig.packageId = e.target.value;
                  })
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white font-mono"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Version</span>
                <input
                  type="text"
                  value={project.androidConfig.versionName}
                  onChange={(e) =>
                    commitProjectUpdate((d) => {
                      d.androidConfig.versionName = e.target.value;
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Code</span>
                <input
                  type="number"
                  min={1}
                  value={project.androidConfig.versionCode}
                  onChange={(e) =>
                    commitProjectUpdate((d) => {
                      d.androidConfig.versionCode = Math.max(1, Number(e.target.value));
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs">
            {ANDROID_PERMISSIONS.map((perm) => {
              const checked = project.androidConfig.permissions.includes(perm.id);
              return (
                <label key={perm.id} className="inline-flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      commitProjectUpdate((d) => {
                        d.androidConfig.permissions = e.target.checked
                          ? [...new Set([...d.androidConfig.permissions, perm.id])]
                          : d.androidConfig.permissions.filter((p) => p !== perm.id);
                      })
                    }
                  />
                  {perm.label}
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-slate-800">
            <input
              type="text"
              placeholder="Release Keystore path (.jks)"
              value={keystorePath}
              onChange={(e) => setKeystorePath(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
            <input
              type="password"
              placeholder="Keystore password"
              value={keystorePassword}
              onChange={(e) => setKeystorePassword(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
            <input
              type="text"
              placeholder="Key alias"
              value={keyAlias}
              onChange={(e) => setKeyAlias(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
            <input
              type="password"
              placeholder="Key password"
              value={keyPassword}
              onChange={(e) => setKeyPassword(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBuildAndroid('debug-apk')}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-xs font-semibold text-white"
            >
              Build Debug APK
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBuildAndroid('release-apk')}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
            >
              Build Release APK
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBuildAndroid('aab')}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
            >
              Build Signed AAB (Google Play)
            </button>
          </div>

          {buildError && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200 flex flex-col gap-1.5">
              <div className="font-semibold">{buildError}</div>
              {buildInstructions.map((inst, i) => (
                <div key={i}>• {inst}</div>
              ))}
            </div>
          )}

          {buildLogs.length > 0 && (
            <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300 max-h-48 overflow-y-auto">
              {buildLogs.join('\n')}
            </pre>
          )}

          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-400 flex flex-col gap-1">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-400" /> Installation & Google Play Checklist
            </div>
            <div>1. Install Debug APK on a phone via USB: <code>adb install app-debug.apk</code></div>
            <div>2. For Google Play Store: register a Google Play Console developer account, prepare privacy policy & store listing, and upload the signed <code>.aab</code> bundle.</div>
          </div>
        </section>
      </div>
    </div>
  );
};
