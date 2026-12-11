// Passive File System Access probes on stored handles may never settle. Give
// them a bounded opportunity to return; the native operation is not cancellable.
export async function withinFileSystemProbeBudget<T>(probe: Promise<T>): Promise<T | undefined> {
  let timer: number | undefined;
  try {
    return await Promise.race([probe, new Promise<undefined>(resolve => { timer = window.setTimeout(resolve, 500); })]);
  } finally { window.clearTimeout(timer); }
}

export type PermissionMode = 'read' | 'readwrite';
export type PermissionHandle = Pick<FileSystemHandle, 'name'> & {
  queryPermission?(options: { mode: PermissionMode }): Promise<PermissionState>;
  requestPermission?(options: { mode: PermissionMode }): Promise<PermissionState>;
};

export async function queryHandlePermission(handle: PermissionHandle, mode: PermissionMode): Promise<PermissionState | undefined> {
  if (!handle.queryPermission) return;
  // A timeout means access is unconfirmed, not granted or explicitly denied.
  return (await withinFileSystemProbeBudget(handle.queryPermission({ mode }))) ?? 'prompt';
}
