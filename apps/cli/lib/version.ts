import { PROTOCOL_FINGERPRINT } from '@molbench/protocol/fingerprint';

// Injected by scripts/build-cli.ts; absent when the CLI runs from a source checkout.
declare const __MOLBENCH_CLI_BUILD__: { version: string; commit: string } | undefined;

export function versionText() {
  const build = typeof __MOLBENCH_CLI_BUILD__ === 'object' ? __MOLBENCH_CLI_BUILD__ : null;
  return 'molbench ' + (build ? build.version + ' (' + build.commit + ')' : 'source checkout') + '\nprotocol ' + PROTOCOL_FINGERPRINT;
}

