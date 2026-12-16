import React from 'react';
import CloningGraph from './CloningGraph';
import { useWorkbenchView } from './WorkbenchViewContext';
import SequenceMaterialDropZone from './SequenceMaterialDropZone';

function CloningHistory(props: React.ComponentProps<typeof CloningGraph>) {
  const { getDocumentViewState, getHasDraft } = useWorkbenchView();
  const graph = <CloningGraph key={getDocumentViewState()?.documentKey} {...props} />;
  return props.onInspectSequence || getHasDraft() ? graph : <SequenceMaterialDropZone>{graph}</SequenceMaterialDropZone>;
}

export default React.memo(CloningHistory);
