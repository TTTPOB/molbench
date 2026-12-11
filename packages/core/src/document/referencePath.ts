import { businessError } from '@molbench/protocol/errors';
import type { ProjectReference, ReferencePosition } from '@molbench/protocol/schema';

export type ReferenceLocation = ReferencePosition;
export const referencePositionKey = ({ rootId, path }: ReferenceLocation) => JSON.stringify([rootId, path]);
export type ReferenceLocator = Pick<ProjectReference, 'relative_path' | 'rooted'>;

export const referenceLocator = ({ rooted, relative_path }: ReferenceLocator): ReferenceLocator =>
  ({ rooted, ...(relative_path === undefined ? {} : { relative_path }) });

function fileParts(path: string): string[] {
  const parts = path.split('/');
  if (/[\\\0]/.test(path) || parts.some(part => !part || /^[a-z][a-z\d+.-]*:/i.test(part))
    || parts.at(-1) === '.' || parts.at(-1) === '..') throw businessError('REFERENCE_INVALID_PATH', { path });
  return parts;
}

function normalizeParts(parts: string[], base: string[] = []): string[] | undefined {
  const result = [...base];
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      if (!result.length) return;
      result.pop();
    } else result.push(part);
  }
  return result;
}

export function normalizeReferenceLocation({ rootId, path, rootLabel }: ReferenceLocation): ReferenceLocation {
  if (!rootId) throw businessError('REFERENCE_LOCATION_REQUIRED');
  const parts = normalizeParts(fileParts(path));
  if (!parts) throw businessError('REFERENCE_OUTSIDE_ROOT', { path });
  return { rootId, path: parts.join('/'), ...(rootLabel === undefined ? {} : { rootLabel }) };
}

/** The relative hint only applies inside a different mounted root. */
export function referenceLocations(holder: ReferenceLocation | undefined, locator: ReferenceLocator): ReferenceLocation[] {
  const { root_id: rootId, rel_path: path, root_label: rootLabel } = locator.rooted;
  const rooted = normalizeReferenceLocation({ rootId, path, rootLabel });
  const relative = locator.relative_path === undefined ? undefined : fileParts(locator.relative_path);
  if (!holder || holder.rootId === rootId || !relative) return [rooted];
  const from = normalizeReferenceLocation(holder);
  const parts = normalizeParts(relative, from.path.split('/').slice(0, -1));
  return parts ? [{ ...from, path: parts.join('/') }, rooted] : [rooted];
}

export function referenceLocatorFor(holder: ReferenceLocation | undefined, target: ReferenceLocation): ReferenceLocator {
  const to = normalizeReferenceLocation(target);
  const rooted = { root_id: to.rootId, rel_path: to.path, root_label: to.rootLabel ?? to.rootId };
  if (!holder || holder.rootId !== to.rootId) return { rooted };
  const base = normalizeReferenceLocation(holder).path.split('/').slice(0, -1), destination = to.path.split('/');
  let shared = 0;
  while (shared < base.length && shared < destination.length - 1 && base[shared] === destination[shared]) shared++;
  return { rooted, relative_path: [...base.slice(shared).map(() => '..'), ...destination.slice(shared)].join('/') };
}
