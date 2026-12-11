import { queryHandlePermission } from '../files/fileSystemProbe.ts';
import type { PermissionHandle, PermissionMode } from '../files/fileSystemProbe.ts';
type HandleMetadata = {
  sessions?: readonly { handle?: PermissionHandle | null; fileStatus?: { fileName?: string | null }; origin?: { sourceHandle?: PermissionHandle | null; fileName?: string | null; directory?: PermissionHandle | null } }[];
};
// Chrome 122+ can re-authorize all remembered entries in one native prompt
// when requestPermission is called on any one previously stored handle.
export function workspaceHandles(metadata?: HandleMetadata) {
  const handles = new Map<PermissionHandle, { handle: PermissionHandle; mode: PermissionMode; label: string }>();
  const add = (handle: PermissionHandle | null | undefined, mode: PermissionMode, label?: string | null) => {
    if (!handle?.queryPermission) return;
    const before = handles.get(handle);
    handles.set(handle, { handle, mode: before?.mode === 'readwrite' ? before.mode : mode, label: label || handle.name });
  };
  for (const session of metadata?.sessions || []) {
    add(session.handle, 'readwrite', session.fileStatus?.fileName);
    add(session.origin?.sourceHandle, 'read', session.origin?.fileName);
    add(session.origin?.directory, 'readwrite', session.origin?.directory?.name);
  }
  return [...handles.values()];
}
export async function queryWorkspacePermissions(metadata?: HandleMetadata) {
  const entries = await Promise.all(workspaceHandles(metadata).map(async item => {
    try { return { ...item, permission: await queryHandlePermission(item.handle, item.mode) }; }
    catch (cause) { return { ...item, permission: 'denied' satisfies PermissionState, error: cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined }; }
  }));
  const pending = entries.filter(item => item.permission !== 'granted');
  return { entries, pending };
}
// Called directly by the button handler, before any await that could consume
// transient user activation. Never auto-request a prompt during startup.
export function requestWorkspacePermission(pending: readonly ReturnType<typeof workspaceHandles>[number][]) {
  const target = pending.find(item => item.mode === 'readwrite') || pending[0];
  return target ? target.handle.requestPermission?.({ mode: target.mode }) ?? Promise.resolve<PermissionState>('denied') : Promise.resolve<PermissionState>('granted');
}
