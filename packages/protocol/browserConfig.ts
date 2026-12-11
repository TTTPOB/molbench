import { fail } from './errors.ts';
const boolean = (value: unknown): value is boolean => typeof value === 'boolean';
const stringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const fields = {
  algorithmApiBasePath: (value: unknown): value is '/api/' => value === '/api/',
  bridgeBasePath: (value: unknown): value is '/collab' => value === '/collab',
  externalRequestsEnabled: boolean,
  deferEnzymeCounts: boolean,
  allowedExternalUrlPrefixes: stringArray,
  excludedDirectoryNames: stringArray,
} as const;

type GuardValue<Guard> = Guard extends (value: unknown) => value is infer Value ? Value : never;
export type BrowserConfig = { [Field in keyof typeof fields]: GuardValue<typeof fields[Field]> };

function isBrowserConfig(value: unknown): value is BrowserConfig {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(fields).every(([key, check]) => check(Reflect.get(value, key)));
}

/** Browser-safe runtime configuration wire contract. */
export function validateBrowserConfig(value: unknown): BrowserConfig {
  if (!isBrowserConfig(value)) fail('INVALID_BROWSER_CONFIG', { path: value !== null && typeof value === 'object' ? Object.entries(fields).find(([key, check]) => !check(Reflect.get(value, key)))?.[0] || '' : '', expectedKeys: Object.keys(fields) });
  const unexpectedKeys = Object.keys(value).filter(key => !Object.hasOwn(fields, key));
  if (unexpectedKeys.length) fail('INVALID_BROWSER_CONFIG', { path: '', unexpectedKeys, expectedKeys: Object.keys(fields) });
  return value;
}
