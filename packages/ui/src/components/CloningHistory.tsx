import React from 'react';
import CloningGraph from './CloningGraph';
import { useDocumentViewport, useProjectView } from './WorkbenchViewContext';
import SequenceMaterialDropZone from './SequenceMaterialDropZone';

function CloningHistory(props: React.ComponentProps<typeof CloningGraph>) {
  const { getDocumentViewState } = useDocumentViewport();
  const { getHasDraft } = useProjectView();
  const graph = <CloningGraph key={getDocumentViewState()?.documentKey} {...props} />;
  return props.onInspectSequence || getHasDraft() ? graph : <SequenceMaterialDropZone>{graph}</SequenceMaterialDropZone>;
}

export default React.memo(CloningHistory);
