import React from 'react';
import MainSequenceEditor from './MainSequenceEditor';

// The workspace publishes prepared DNA atomically; layout size is not loading state.
export function WorkbenchSequenceCanvas({ readOnly, sequenceTools, displayToolbar, editorToolbarHost, renderNavigation, tabReading }: Pick<React.ComponentProps<typeof MainSequenceEditor>, 'readOnly' | 'sequenceTools' | 'displayToolbar' | 'editorToolbarHost' | 'renderNavigation' | 'tabReading'>) {
  return <div className="workbench-sequence-canvas" style={{ height: '100%' }}>
    <MainSequenceEditor renderNavigation={renderNavigation} tabReading={tabReading} editorToolbarHost={editorToolbarHost} height="100%" readOnly={readOnly} sequenceTools={sequenceTools} displayToolbar={displayToolbar} />
  </div>;
}

export default WorkbenchSequenceCanvas;
