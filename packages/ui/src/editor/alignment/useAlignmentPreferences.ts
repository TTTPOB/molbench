import { useCallback, useSyncExternalStore } from 'react';
import type { Identifier } from '@molbench/protocol/schema';
import { defaultSequencingDisplay, type SequencingDisplaySettings } from '@molbench/core/editor/alignmentLayout';
import { useWorkbenchView } from '../../components/WorkbenchViewContext';

/** Sequencing layers share the material's canonical display owner, never a separate browser store. */
export function useSequencingDisplay(sequenceId: Identifier | null): readonly [SequencingDisplaySettings, (patch: Partial<SequencingDisplaySettings>) => void] {
  const owner = useWorkbenchView().getDocumentViewState();
  const subscribe = useCallback((listener: () => void) => owner?.subscribe(listener) ?? (() => {}), [owner]);
  const snapshot = useCallback(() => owner && sequenceId !== null
    ? owner.read('display', 'sequence', sequenceId).sequencingDisplay ?? defaultSequencingDisplay : defaultSequencingDisplay, [owner, sequenceId]);
  const display = useSyncExternalStore(subscribe, snapshot, snapshot);
  const update = useCallback((patch: Partial<SequencingDisplaySettings>) => {
    if (!owner || sequenceId === null) return;
    const current = owner.read('display', 'sequence', sequenceId).sequencingDisplay ?? defaultSequencingDisplay;
    owner.write('display', { sequencingDisplay: { ...current, ...patch } }, 'user', 'sequence', sequenceId);
  }, [owner, sequenceId]);
  return [display, update];
}
