import {
  AUTH_COMPANION_CSS,
  AUTH_COMPANION_TEMPLATES,
  CINEMATIC_TYPOGRAPHY_CSS,
  CINEMATIC_BURST_KEYFRAMES,
  CINEMATIC_PRESS_VARIANTS,
  DEMO_PACKS,
  STOREFRONT_PRESENTATION_CSS,
  STOREFRONT_STORIES,
  isSafeIdentifier,
  Project,
  projectToCommandText,
  slugify,
  stripSecrets,
} from '@templateforge/core';
import { SUPPORT_CHAT_WIDGET_TSX } from './supportChatUiTemplate.js';
import { AUTH_COMPANION_TSX } from './authCompanionTemplate.js';
import { STOREFRONT_SALES_TSX } from './storefrontSalesTemplate.js';
import { COMPONENT_SNIPPETS } from './emitters/coreEmitters.js';
import { DOMAIN_SNIPPETS, getActionSnippet } from './emitters/domainEmitters.js';
import { isEcommerceStorefrontProject } from './emitters/supportContracts.js';
import { buildStorePoliciesDataModule, SUPPORT_CENTER_TSX } from './emitters/supportFrontendEmitter.js';
import { GENERATED_APP_RUNTIME_TSX, GENERATED_DATA_STORE_TS } from './runtimeTemplate.js';

export interface GeneratedAppResult {
  files: Record<string, string>;
  usedTemplates: string[];
  dependencies: string[];
}

const DETERMINISTIC_FALLBACK_TIMESTAMP = '1970-01-01T00:00:00.000Z';

export function canonicalizeJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJsonValue(item)) as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src).sort()) {
    const fieldValue = src[key];
    if (fieldValue !== undefined) {
      out[key] = canonicalizeJsonValue(fieldValue);
    }
  }
  return out as T;
}

export function sortFileMap(files: Record<string, string>): Record<string, string> {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(files).sort()) {
    sorted[key] = files[key];
  }
  return sorted;
}

export function normalizeProjectForGeneration(rawProject: Project): Project {
  return canonicalizeJsonValue(stripSecrets(rawProject));
}

export function resolveDeterministicTimestamp(
  project: Pick<Project, 'updatedAt' | 'createdAt'>,
): string {
  if (typeof project.updatedAt === 'string' && project.updatedAt.trim().length >= 10) {
    return project.updatedAt;
  }
  if (typeof project.createdAt === 'string' && project.createdAt.trim().length >= 10) {
    return project.createdAt;
  }
  return DETERMINISTIC_FALLBACK_TIMESTAMP;
}

export function collectUsedTemplateIds(project: Project): string[] {
  const used = new Set<string>();
  for (const page of project.pages) {
    for (const comp of Object.values(page.components)) {
      used.add(comp.templateId);
    }
  }
  return Array.from(used).sort();
}

function buildUsedComponentsModule(usedTemplates: string[], hasAuthCompanion: boolean): string {
  const entries: string[] = [];
  for (const templateId of usedTemplates) {
    const impl =
      COMPONENT_SNIPPETS[templateId] ??
      DOMAIN_SNIPPETS[templateId] ??
      (templateId.startsWith('action.') ? getActionSnippet(templateId) : undefined);

    if (impl) {
      entries.push(`  ${JSON.stringify(templateId)}: ${impl}`);
    } else {
      entries.push(
        `  ${JSON.stringify(templateId)}: ({ node }) => <div className="border rounded p-3 text-xs">{String(node.templateId)}</div>`,
      );
    }
  }

  return `import React from 'react';
import { ComponentNode, RuntimeAPI, formatCurrency, triggerDownload } from '../runtime/AppRuntime';
${hasAuthCompanion ? "import { authCompanionTarget, reportAuthResult, useAuthFieldErrors } from './AuthCompanion';" : ''}

export type TemplateRenderFn = (props: {
  node: ComponentNode;
  runtime: RuntimeAPI;
  children?: React.ReactNode;
}) => React.ReactNode;

export const USED_TEMPLATES: Record<string, TemplateRenderFn> = {
${entries.join(',\n')}
};
`;
}

export function generateAppFiles(rawProject: Project, options: { productSeo?: boolean } = {}): GeneratedAppResult {
  const project = normalizeProjectForGeneration(rawProject);
  const deterministicUpdatedAt = resolveDeterministicTimestamp(project);
  const usedTemplates = collectUsedTemplateIds(project);
  const hasAuthCompanion = AUTH_COMPANION_TEMPLATES.some(id => usedTemplates.includes(id));
  const hasStorefrontSales = usedTemplates.includes('ecom.product_catalog') || usedTemplates.includes('ecom.product_detail');
  const hasEcommerceSupport = isEcommerceStorefrontProject(usedTemplates);
  const slugName = slugify(project.name);
  const story = project.presentation === 'cinematic' ? STOREFRONT_STORIES[project.demoPack ?? 'default'] : undefined;

  const rawDependencies: Record<string, string> = {
    '@capacitor/core': '^6.2.0',
    '@tanstack/react-query': '^5.108.4',
    react: '^18.3.1',
    'react-dom': '^18.3.1',
  };

  if (usedTemplates.some((t) => t.startsWith('device.'))) {
    rawDependencies['@capacitor/filesystem'] = '^6.0.1';
    rawDependencies['@capacitor/share'] = '^6.0.3';
  }
  const dependencies = canonicalizeJsonValue(rawDependencies);

  const packageJson = {
    name: slugName,
    version: project.androidConfig.versionName || '1.0.0',
    private: true,
    type: 'module',
    scripts: canonicalizeJsonValue({
      dev: 'vite',
      build: 'tsc --noEmit && vite build',
      preview: 'vite preview',
    }),
    dependencies,
    devDependencies: canonicalizeJsonValue({
      '@types/react': '^18.3.18',
      '@types/react-dom': '^18.3.5',
      '@vitejs/plugin-react': '^4.3.4',
      autoprefixer: '^10.4.20',
      postcss: '^8.5.3',
      tailwindcss: '^3.4.17',
      typescript: '^5.7.3',
      vite: '^6.1.0',
    }),
  };

  const packageLock = {
    name: slugName,
    version: packageJson.version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': {
        name: slugName,
        version: packageJson.version,
        dependencies,
        devDependencies: packageJson.devDependencies,
      },
    },
  };

  const capacitorConfig = `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: ${JSON.stringify(project.androidConfig.packageId || 'com.templateforge.app')},
  appName: ${JSON.stringify(project.androidConfig.appName || project.name)},
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
`;

  const files: Record<string, string> = {
    'package.json': JSON.stringify(packageJson, null, 2),
    'package-lock.json': JSON.stringify(packageLock, null, 2),
    'vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: ${JSON.stringify(project.webPublishConfig.basePath || './')},
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
});
`,
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          useDefineForClassFields: true,
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          skipLibCheck: true,
          moduleResolution: 'Bundler',
          allowImportingTsExtensions: true,
          isolatedModules: true,
          noEmit: true,
          jsx: 'react-jsx',
          strict: true,
        },
        include: ['src'],
      },
      null,
      2,
    ),
    'tailwind.config.cjs': `module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [],
};
`,
    'postcss.config.cjs': `module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`,
    'capacitor.config.ts': capacitorConfig,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(project.webPublishConfig.siteTitle || project.name)}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    'project.json': JSON.stringify(project, null, 2),
    'commands.txt': projectToCommandText(project),
    'template-lock.json': JSON.stringify(
      {
        lockfileVersion: 1,
        projectId: project.id,
        generatedAt: deterministicUpdatedAt,
        templates: Object.fromEntries(
          usedTemplates.map((id) => [
            id,
            {
              version: project.templateVersions[id] || '1.0.0',
            },
          ]),
        ),
      },
      null,
      2,
    ),
    '.env.example': `# Environment Configuration for ${project.name}\nPORT=4000\nHOST=127.0.0.1\nAUTH_SECRET=replace-with-a-32-byte-hex-secret\n`,
    'README.md': `# ${project.name}

${project.description}

Generated as a standalone application by TemplateForge Studio. This application has **zero runtime dependency** on TemplateForge Studio.

## Quick Start (Web)

\`\`\`bash
npm install
npm run dev
\`\`\`

## Production Build

\`\`\`bash
npm run build
\`\`\`

Static output is written to \`dist/\` and can be hosted on any static web host or local HTTP server.

## Android Packaging (Capacitor)

\`\`\`bash
npm install @capacitor/cli @capacitor/android
npx cap add android
npm run build && npx cap sync android
cd android && ./gradlew assembleDebug
\`\`\`

## Included Templates (${usedTemplates.length})

${usedTemplates.map((t) => `- \`${t}\``).join('\n')}
`,
    'public/.gitkeep': '',
    'src/vite-env.d.ts': '/// <reference types="vite/client" />',
    'src/index.css': `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n${project.presentation ? STOREFRONT_PRESENTATION_CSS : ''}${project.presentation === 'cinematic' ? CINEMATIC_TYPOGRAPHY_CSS : ''}${hasAuthCompanion ? AUTH_COMPANION_CSS : ''}`,
    'src/main.tsx': `import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './index.css';

const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
`,
    'src/projectData.ts': `import type { GeneratedProjectData } from './runtime/dataStore';\n\nexport const PROJECT_DATA: GeneratedProjectData = ${JSON.stringify(canonicalizeJsonValue({ ...project, productSeo: options.productSeo === true || undefined, story, demoCopy: project.demoPack ? { headline: DEMO_PACKS[project.demoPack].headline, subtitle: DEMO_PACKS[project.demoPack].subtitle } : undefined }), null, 2)} as unknown as GeneratedProjectData;\n`,
    'src/runtime/dataStore.ts': GENERATED_DATA_STORE_TS,
    'src/runtime/AppRuntime.tsx': GENERATED_APP_RUNTIME_TSX,
    'src/components/UsedTemplates.tsx': buildUsedComponentsModule(usedTemplates, hasAuthCompanion),
    'src/pages/PageRenderer.tsx': `import React from 'react';
import { ComponentNode, PageDef, useRuntime } from '../runtime/AppRuntime';
import { USED_TEMPLATES } from '../components/UsedTemplates';
${hasAuthCompanion ? "import { AuthCompanion, authRootRange } from '../components/AuthCompanion';" : ''}
${hasStorefrontSales ? "import { StorefrontSalesPanel } from '../components/StorefrontSales';" : ''}
${hasEcommerceSupport ? "import { SupportCenter } from '../components/SupportCenter';" : ''}

const RenderNode: React.FC<{ page: PageDef; id: string }> = ({ page, id }) => {
  const runtime = useRuntime();
  const node: ComponentNode | undefined = page.components[id];
  if (!node) return null;
  const Comp = USED_TEMPLATES[node.templateId];
  if (!Comp) return null;
  const children = node.childIds.length > 0
    ? <>{node.childIds.map((cid) => <RenderNode key={cid} page={page} id={cid} />)}</>
    : undefined;
  return <>{Comp({ node, runtime, children })}</>;
};

export const PageRenderer: React.FC = () => {
  const runtime = useRuntime();
  const page = (runtime.project.pages.find((p) => p.id === runtime.activePageId) ?? runtime.project.pages[0]) as unknown as PageDef;
  if (!page) return null;
  const cinematic = runtime.project.presentation === 'cinematic';
  const storefront = cinematic && page.id === runtime.project.pages[0]?.id;
  const renderRoot = (id: string) => <RenderNode key={id} page={page} id={id} />;
  ${hasAuthCompanion ? `const forms = authRootRange(page.rootComponentIds, page.components);
  const roots = forms ? [
    ...page.rootComponentIds.slice(0, forms[0]).map(renderRoot),
    <AuthCompanion key={page.id + '-auth-companion'} scope={runtime.project.id} asset={import.meta.env.BASE_URL + 'demo-media/auth-shadow-companion.png'}>
      {page.rootComponentIds.slice(forms[0], forms[1] + 1).map(renderRoot)}
    </AuthCompanion>,
    ...page.rootComponentIds.slice(forms[1] + 1).map(renderRoot),
  ] : page.rootComponentIds.map(renderRoot);` : 'const roots = page.rootComponentIds.map(renderRoot);'}
  return (
    <div className={'max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-4 ' + (storefront ? 'tf-home-surface' : cinematic ? 'tf-inner-surface' : '')}
      style={cinematic && !storefront ? { backgroundColor: runtime.project.theme.backgroundColor } : undefined}>
      {roots}
      ${hasStorefrontSales ? `{Object.values(page.components).some((c) => c.templateId === 'ecom.product_catalog') && <StorefrontSalesPanel mode="catalog" />}
      {!Object.values(page.components).some((c) => c.templateId === 'ecom.product_catalog') && Object.values(page.components).some((c) => c.templateId === 'ecom.product_detail') && <StorefrontSalesPanel mode="detail" />}` : ''}
      ${hasEcommerceSupport ? '\n      <SupportCenter />' : ''}
    </div>
  );
};
`,
    'src/App.tsx': `import React from 'react';
import { PROJECT_DATA } from './projectData';
import { RuntimeProvider } from './runtime/AppRuntime';
import { PageRenderer } from './pages/PageRenderer';
${hasEcommerceSupport ? "import { SupportChatWidget } from './components/SupportChatWidget';" : ''}

function animatePress(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const control = target.closest('button:not(:disabled), summary');
  if (!control || typeof control.animate !== 'function') return;
  control.getAnimations().find(animation => animation.id === 'tf-button-burst')?.cancel();
  if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  const role = control.getAttribute('data-cinematic-role') ?? '';
  if (role === 'nav' || role === 'details') return;
  const variants: Record<string, Keyframe[]> = ${JSON.stringify(CINEMATIC_PRESS_VARIANTS)};
  const burst = control.animate(variants[role] ?? ${JSON.stringify(CINEMATIC_BURST_KEYFRAMES)}, { duration: 430, easing: 'ease-out' });
  burst.id = 'tf-button-burst';
}

export default function App() {
  return (
    <div
      className={'tf-brand-' + (PROJECT_DATA.presentation || 'standard')}
      onClickCapture={PROJECT_DATA.presentation === 'cinematic' ? event => animatePress(event.target) : undefined}
      style={{
        backgroundColor: PROJECT_DATA.theme.backgroundColor,
        color: PROJECT_DATA.theme.textColor,
        minHeight: '100vh',
      }}
    >
      {PROJECT_DATA.presentation === 'cinematic' && (
        <div className="tf-site-backdrop" aria-hidden="true">
          <div className="tf-site-viewport">
            <img src={import.meta.env.BASE_URL + 'demo-media/' + (PROJECT_DATA.demoPack || 'workspace') + '.jpg'} alt="" />
            <img className="tf-broadcast-middle" src={import.meta.env.BASE_URL + 'demo-media/' + (PROJECT_DATA.demoPack || 'workspace') + '-scene-1.jpg'} alt="" />
            <img className="tf-broadcast-finale" src={import.meta.env.BASE_URL + 'demo-media/' + (PROJECT_DATA.demoPack || 'workspace') + '-scene-3.jpg'} alt="" />
          </div>
        </div>
      )}
      <RuntimeProvider>
        <PageRenderer />
        ${hasEcommerceSupport ? '<SupportChatWidget storeName={PROJECT_DATA.name} primaryColor={PROJECT_DATA.theme.primaryColor} />' : ''}
      </RuntimeProvider>
    </div>
  );
}
`,
  };

  if (hasAuthCompanion) files['src/components/AuthCompanion.tsx'] = AUTH_COMPANION_TSX;
  if (hasStorefrontSales) files['src/components/StorefrontSales.tsx'] = STOREFRONT_SALES_TSX;
  if (hasEcommerceSupport) {
    files['src/data/storePolicies.ts'] = buildStorePoliciesDataModule({
      ...project,
      updatedAt: deterministicUpdatedAt,
    });
    files['src/components/SupportCenter.tsx'] = SUPPORT_CENTER_TSX;
    files['src/components/SupportChatWidget.tsx'] = SUPPORT_CHAT_WIDGET_TSX;
  }

  for (const asset of project.assets) {
    if (isSafeIdentifier(asset.id)) {
      const ext = asset.mimeType.split('/')[1] || 'png';
      files[`public/assets/${asset.id}.${ext}.txt`] =
        `Asset metadata for ${asset.name} (${asset.mimeType}) — embedded safely in projectData.ts`;
    }
  }

  return {
    files: sortFileMap(files),
    usedTemplates,
    dependencies: Object.keys(dependencies),
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
