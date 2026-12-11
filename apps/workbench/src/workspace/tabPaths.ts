const segments = (path: string) => path.split(/[\\/]/);

/** Number of leading directories that every path shares. */
export function sharedDirectoryDepth(paths: readonly string[]) {
  const [first, ...rest] = paths.map(segments);
  if (!first) return 0;
  let depth = first.length - 1;
  for (const parts of rest) {
    let shared = 0;
    while (shared < depth && shared < parts.length - 1 && parts[shared] === first[shared]) shared++;
    depth = shared;
  }
  return depth;
}

/** Hides the shared directories except the last one, which stays as context. */
export function shortPath(path: string, depth: number) {
  if (depth <= 2) return path;
  return '…/' + segments(path).slice(depth - 1).join('/');
}
