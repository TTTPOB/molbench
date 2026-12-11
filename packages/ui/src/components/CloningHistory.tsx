import React from 'react';
import CloningGraph from './CloningGraph';
import { useWorkbenchView } from './WorkbenchViewContext';
import SequenceMaterialDropZone from './SequenceMaterialDropZone';

function CloningHistory(props: React.ComponentProps<typeof CloningGraph>) {
  const { getDocumentViewState } = useWorkbenchView();
  const documentViewState = getDocumentViewState();
  if (props.onInspectSequence) return <CloningGraph {...props} />;
  return <SequenceMaterialDropZone><CloningGraph key={documentViewState?.documentKey} {...props} /></SequenceMaterialDropZone>;
}

export default React.memo(CloningHistory);
