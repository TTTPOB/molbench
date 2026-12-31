import React from 'react';
import { useCallback } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from '@molbench/i18n';
import CircularMapCanvas, { type CircularMapCanvasProps } from '../../editor/maps/CircularMapCanvas';
import { CircularMapLegend, circularMapLegend, type CircularLegend } from '../../editor/maps/CircularMapLegend';
import ReadonlyLinearMap from '../../editor/maps/ReadonlyLinearMap';
import useLatestCallback from '../../hooks/useLatestCallback';
import type { PrintSnapshot } from './printSnapshot';

interface SequencePrintContentProps {
  snapshot: PrintSnapshot;
  circular: boolean;
  editorName: string;
  contentRef: RefObject<HTMLDivElement>;
  addPaddingBottom: boolean;
  onReady: () => void;
}

/** Only frozen drawing facts enter the paper; neither painter owns content or analysis. */
export default function SequencePrintContent({ snapshot, circular, editorName, contentRef, addPaddingBottom, onReady }: SequencePrintContentProps) {
  const { i18n } = useTranslation('ove');
  const [ready, setReady] = React.useState(false);
  const [legend, setLegend] = React.useState<CircularLegend>();
  const language = i18n.language;
  const captureLegend = useCallback<NonNullable<CircularMapCanvasProps['onScene']>>(scene => {
    setLegend(circularMapLegend(scene, snapshot.source.molecule, scene.font, language, 12));
  }, [snapshot.source.molecule, language]);
  const notifyReady = useLatestCallback(onReady);
  React.useEffect(() => {
    let mounted = true;
    let frame: number | undefined;
    Promise.resolve(document.fonts?.ready).then(() => {
      if (!mounted) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (!mounted) return;
          setReady(true);
          notifyReady();
        });
      });
    });
    return () => { mounted = false; if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [notifyReady]);
  return <div ref={contentRef} data-testid="sequence-print-content" data-ove-print-content="" data-ove-print-editor={editorName} data-ove-print-ready={String(ready)}
    style={{ width: 'fit-content', background: 'white', paddingBottom: addPaddingBottom ? 20 : 0 }}>
    {circular ? <CircularMapCanvas molecule={snapshot.source.molecule} sequenceId={snapshot.source.sequenceId}
      width={400} height={400} display={snapshot.display} analysis={snapshot.circular} analyze={false} showControls={false} sourceColors={snapshot.sourceColors} fitToContent onScene={captureLegend} />
      : <ReadonlyLinearMap molecule={snapshot.source.molecule} analysis={snapshot.analysis} sourceColors={snapshot.sourceColors} display={{...snapshot.rowDisplay,mapPrimerLegend:true}} width={400} />}
    {!!legend?.rows.length && <div data-testid="sequence-print-label-legend" style={{ marginTop: 8 }}>
      <CircularMapLegend legend={legend} paged />
    </div>}
  </div>;
}
