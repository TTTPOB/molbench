import { useState } from 'react';

// The host can publish a draft before the panel's write resolves. Match the
// receipt to that version, not to the arrival order of the two updates.
export function useDraftWriteFeedback(draftVersion: number | undefined) {
  const [writtenVersion, setWrittenVersion] = useState<number>();
  const clear = () => setWrittenVersion(undefined);
  const accept = (result: { draftVersion: number }) => {
    if (draftVersion !== undefined && result.draftVersion !== draftVersion) setWrittenVersion(result.draftVersion);
  };
  return { current: writtenVersion !== undefined && writtenVersion === draftVersion, clear, accept };
}
