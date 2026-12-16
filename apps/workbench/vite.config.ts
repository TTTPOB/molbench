import react from '@vitejs/plugin-react';
import { searchForWorkspaceRoot, type Plugin, type UserConfig } from 'vite';
import { loadConfig, serviceAddress } from '@molbench/config';

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// MUI v5 per-icon paths are CommonJS, and Vite 8 imports their module object as the default
// export; browser bundles therefore resolve them to the package's ESM copies.
export const muiIconPathAlias = { find: /^@mui\/icons-material\/(\w+)$/, replacement: '@mui/icons-material/esm/$1.js' };

export const workbenchOptimizeDeps = {
  // A reused prebundle is keyed on lockfile/config, not the current source import graph.
  // Scan it on startup so newly used packages don't reload an open workbench.
  force: true,
  entries: ['index.html', 'guide.html', 'src/**/*.worker.ts'],
  include: [
    'react',
    'react-dom',
    'react-redux',
    'i18next',
    'react-i18next',
    '@mui/material',
    // The codec selects this CJS browser runtime through a conditional package import.
    'protobufjs/dist/protobuf.js',
    // Opening/saving a compressed project loads this lazily.
    '@hpcc-js/wasm-zstd',
  ],
};

/** Third-party notices exposure: one source of truth, two surfaces. Development serves the
 *  repository-root THIRD_PARTY_NOTICES.txt at /THIRD_PARTY_NOTICES.txt; production emits the same
 *  file as a build artifact. No second copy is committed under apps/workbench/public. */
export function thirdPartyNoticesPlugin(rootDir = resolve(import.meta.dirname, '../..')): Plugin {
  const noticesFile = resolve(rootDir, 'THIRD_PARTY_NOTICES.txt');
  const readNotices = () => {
    if (!existsSync(noticesFile)) throw new Error('THIRD_PARTY_NOTICES.txt is missing at ' + noticesFile + '; run `yarn generate:notices` or scripts/generate-third-party-notices.ts first.');
    return readFileSync(noticesFile, 'utf8');
  };
  return {
    name: 'molbench-third-party-notices',
    configureServer(server) {
      server.middlewares.use('/THIRD_PARTY_NOTICES.txt', (_request, response) => {
        try {
          response.setHeader('Content-Type', 'text/plain; charset=utf-8');
          response.end(readNotices());
        } catch (error) {
          response.statusCode = 500;
          response.end('THIRD_PARTY_NOTICES.txt is not available: ' + (error instanceof Error ? error.message : String(error)));
        }
      });
    },
    generateBundle(_, bundle) {
      if (bundle['THIRD_PARTY_NOTICES.txt']) return;
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: Buffer.from(readNotices(), 'utf8') });
    },
  };
}

export default (): UserConfig => {
  const { config } = loadConfig();
  const workbench = serviceAddress(config.workbench.url);
  return {
    server: {
      fs: { allow: [searchForWorkspaceRoot(import.meta.dirname), resolve(import.meta.dirname, '../../docs')] },
      host: workbench.host, port: workbench.port, strictPort: true,
      watch: { usePolling: true, interval: 300 },
      proxy: {
        '/api': { target: config.algorithm_api.url, rewrite: (path) => path.replace(/^\/api/, '') },
        '/collab': { target: config.bridge.url, rewrite: (path) => path.replace(/^\/collab/, '') },
      },
    },
    resolve: {
      alias: [muiIconPathAlias],
      dedupe: ['react', 'react-dom', 'react-redux', 'redux', 'redux-form', 'i18next', 'react-i18next']
    },
    plugins: [react(), thirdPartyNoticesPlugin()],
    optimizeDeps: workbenchOptimizeDeps,
    build: {
      outDir: 'build',
      rolldownOptions: {
        input: ['index.html', 'guide.html'].map(file => resolve(import.meta.dirname, file)),
      },
      cssMinify: 'esbuild',
      // Keep the existing growth budget; actual module ownership is checked by yarn build.
      // html2canvas, compression and the layout worker load separately.
      chunkSizeWarningLimit: 6000,
    },
  };
};
