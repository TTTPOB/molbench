import type { EditEvent } from '@molbench/protocol/schema';
import { requireCore } from './shared.ts';

/** Preserve the history categories visible to both human and Agent viewports. */
export function editHistoryType(events: EditEvent[] | null | undefined) {
  requireCore(Array.isArray(events) && events.length > 0, 'INVALID_EDIT', 'History needs ordered edit events');
  const types = events.map(event => {
    if (event.kind === 'splice') {
      // The effective-edit producer supplies the complete insertion for splice events.
      const insertion = typeof event.insert === 'string' ? event.insert : event.insert?.sequence;
      requireCore(typeof insertion === 'string', 'INVALID_EDIT', 'A splice needs its complete insertion');
      const inserted = insertion.length;
      return event.span ? (inserted ? 'replace' : 'delete') : 'insert';
    }
    if (event.kind === 'annotations') return 'feature';
    if (event.kind === 'ends') return 'terminal-edit';
    requireCore(['extract', 'reverseComplement', 'rotate', 'topology', 'properties'].some(kind => kind === event.kind),
      'INVALID_EDIT', 'An edit history category needs a supported primitive');
    return 'sequence';
  });
  if (types.every(type => type === types[0])) return types[0];
  return events.every(event => event.kind === 'splice') ? 'replace' : 'sequence';
}
