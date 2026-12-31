import React from 'react';
import useSettledSize from '../hooks/useSettledSize';
import LayoutSkeleton from './LayoutSkeleton';
import { useSequenceAnalysis } from '../editor/SequenceAnalysisContext';
import MapView, { type MapViewProps } from './MapView';
import { useDocumentViewport } from './WorkbenchViewContext';

type DisplayPanelProps<Props extends MapViewProps> = Props & { displayToolbar?: React.ReactElement | null };

function DisplayPanel<Props extends MapViewProps>({ displayToolbar, ...props }: DisplayPanelProps<Props>) {
  const { getDocumentViewState } = useDocumentViewport();
  const documentViewState = getDocumentViewState();
  const frame = useSequenceAnalysis();
  const sequenceId = frame.phase === 'ready' ? frame.source.sequenceId : null;
  const pane = props.paneId || 'sequence';
  const content = React.useRef<HTMLDivElement>(null);
  const viewDimensions = useSettledSize(content);
  return <div data-testid="map-display-panel"
    style={{ display: 'flex', height: 'calc(100% - ' + (props.tabHeight || 0) + 'px)', minWidth: 0, overflow: 'hidden' }}>
    {displayToolbar && React.cloneElement(displayToolbar, { mapLayout: props.mapLayout || 'linear' })}
    <div ref={content} data-testid="display-view-content" style={{ flex: '1 1 0', minWidth: 0, height: '100%', overflow: 'hidden', position: 'relative' }}>
      {viewDimensions.width > 0 && viewDimensions.height > 0 && <MapView key={`${documentViewState?.sceneKey ?? documentViewState?.documentKey}:${sequenceId}:${pane}`} {...props}
        tabHeight={0} dimensions={viewDimensions} />}
      <LayoutSkeleton shape={props.mapLayout === 'circular' ? 'ring' : 'line'} visible={viewDimensions.pending} />
    </div>
  </div>;
}

export const DisplayMapView = <Props extends MapViewProps>(props: DisplayPanelProps<Props>) => <DisplayPanel {...props} />;
