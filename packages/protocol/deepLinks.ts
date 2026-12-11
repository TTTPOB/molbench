import { normalizeRelPath, ROOT_ID_PATTERN } from './library.ts';

export const DEEP_LINK_PATH = '/go';
export const DEEP_LINK_VIEWS = ['sequence', 'linear', 'circular', 'process'] as const;
const namedKinds = ['annotation', 'primer', 'step'] as const;
export type DeepLinkView = typeof DEEP_LINK_VIEWS[number];
export type DeepLinkRange = { start: number; end: number };
export type DeepLinkTarget = { kind: 'range'; range: DeepLinkRange }
  | { kind: typeof namedKinds[number]; name: string; range?: DeepLinkRange };
export type DeepLink = {
  rootId: string;
  path: string;
  material?: number;
  view?: DeepLinkView;
  target: DeepLinkTarget;
  digest: string;
};

export function isDeepLinkView(value: string): value is DeepLinkView {
  return DEEP_LINK_VIEWS.some(view => view === value);
}

export function parseDeepLinkTarget(input: Partial<Record<'range' | typeof namedKinds[number], string>>): DeepLinkTarget | null {
  const named = namedKinds.filter(kind => input[kind] !== undefined);
  if (named.length > 1) return null;
  let range;
  if (input.range !== undefined) {
    const match = /^([1-9]\d*)-([1-9]\d*)$/.exec(input.range);
    if (!match) return null;
    const start = Number(match[1]), end = Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
    range = { start, end };
  }
  const kind = named[0];
  if (!kind) return range ? { kind: 'range', range } : null;
  const name = input[kind];
  return name?.trim() ? { kind, name, range } : null;
}

export function parseDeepLink(hash: string): DeepLink | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const rootId = params.get('root'), path = params.get('path'), digest = params.get('digest');
  const view = params.get('view'), material = params.get('material');
  if (!rootId || !ROOT_ID_PATTERN.test(rootId) || !path || !digest || !/^[a-f0-9]{64}$/.test(digest)
    || (view !== null && !isDeepLinkView(view))
    || (material !== null && (!/^[1-9]\d*$/.test(material) || !Number.isSafeInteger(Number(material))))) return null;
  const target = parseDeepLinkTarget(Object.fromEntries(params));
  return target && { rootId, path: normalizeRelPath(path), material: material === null ? undefined : Number(material), view: view ?? undefined, target, digest };
}

export function encodeDeepLink({ rootId, path, material, view, target, digest }: DeepLink, origin = '') {
  const params = new URLSearchParams({ root: rootId, path });
  if (material !== undefined) params.set('material', String(material));
  if (view !== undefined) params.set('view', view);
  if (target.kind !== 'range') params.set(target.kind, target.name);
  if (target.range) params.set('range', target.range.start + '-' + target.range.end);
  params.set('digest', digest);
  return origin + DEEP_LINK_PATH + '#' + params;
}
