import { bundleNodeEntry, importBundle } from '@molbench/utils/nodeBundle';

export type SessionRuntime = typeof import('./session-runtime.ts');
let loading: Promise<SessionRuntime> | undefined;

export function bundleRuntime() {
  return bundleNodeEntry(new URL('./session-runtime.ts', import.meta.url), { external: ['@hpcc-js/wasm-zstd'] });
}

export function loadRuntime() {
  return loading ||= (async () => {
    const runtime = await importBundle<SessionRuntime>(await bundleRuntime());
    await runtime.initializeCompression();
    return runtime;
  })();
}
