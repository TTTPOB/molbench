import React from 'react';
import { useCallback } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from '@molbench/i18n';
import CircularMapCanvas, { circularGroupLabel } from '../../editor/maps/CircularMapCanvas';
import type { MapHit } from '../../editor/maps/oveDrawingAdapter';
import ReadonlyLinearMap from '../../editor/maps/ReadonlyLinearMap';
import useLatestCallback from '../../hooks/useLatestCallback';
import type { PrintSnapshot } from './SequencePrintDialog';

/** One merged circular-label group exactly as the painter folded it: its painted name and every member's annotated name. */
type FoldedLabelGroup = { readonly name: string; readonly members: readonly string[] };

/** Paper cannot click a "+N" badge open, so the print copy reads the groups the painter already computed (by drawing id) and lists the annotated member names. */
const readFoldedLabelGroups = (root: HTMLElement | null, labelOf: (id: string) => string | null): readonly FoldedLabelGroup[] => root === null ? []
  : [...root.querySelectorAll('[data-drawing-group]')].flatMap(badge => {
      const ids = JSON.parse(badge.getAttribute('data-drawing-group') ?? '[]') as string[];
      const members = ids.map(labelOf).filter((name): name is string => name !== null);
      return members.length ? [{ name: badge.getAttribute('data-drawing-group-name') as string, members }] : [];
    });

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
  const { t } = useTranslation('ove');
  const [ready, setReady] = React.useState(false);
  const [foldedGroups, setFoldedGroups] = React.useState<readonly FoldedLabelGroup[]>([]);
  const labelIndexRef = React.useRef<ReadonlyMap<string, MapHit> | null>(null);
  const captureLabelIndex = useCallback((scene: { readonly hitIndex: ReadonlyMap<string, MapHit> }) => { labelIndexRef.current = scene.hitIndex; }, []);
  const notifyReady = useLatestCallback(onReady);
  React.useEffect(() => {
    let mounted = true;
    let frame: number | undefined;
    Promise.resolve(document.fonts?.ready).then(() => {
      if (!mounted) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (!mounted) return;
          // The painter already folded crowded labels into "+N" groups; read those groups back so paper can list the members it hides.
          setFoldedGroups(readFoldedLabelGroups(contentRef.current, id => {
            const hit = labelIndexRef.current?.get(id);
            return hit ? circularGroupLabel(hit, snapshot.source.molecule) : null;
          }));
          setReady(true);
          notifyReady();
        });
      });
    });
    return () => { mounted = false; if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [notifyReady, contentRef, snapshot.source.molecule]);
  return <div ref={contentRef} data-testid="sequence-print-content" data-ove-print-content="" data-ove-print-editor={editorName} data-ove-print-ready={String(ready)}
    style={{ width: 'fit-content', background: 'white', paddingBottom: addPaddingBottom ? 20 : 0 }}>
    {circular ? <CircularMapCanvas molecule={snapshot.source.molecule} sequenceId={snapshot.source.sequenceId}
      width={400} height={400} display={snapshot.display} analysis={snapshot.circular} analyze={false} showControls={false} fitToContent onScene={captureLabelIndex} />
      : <ReadonlyLinearMap molecule={snapshot.source.molecule} analysis={snapshot.analysis} display={{...snapshot.rowDisplay,mapPrimerLegend:true}} width={400} />}
    {foldedGroups.length > 0 && <div data-testid="sequence-print-label-legend" style={{ width: 400, marginTop: 8, color: 'black', fontSize: 12, lineHeight: 1.5, overflowWrap: 'anywhere' }}>
      <div style={{ fontWeight: 'bold' }}>{t('annotationGroup.printLegendTitle')}</div>
      {foldedGroups.map((group, index) => <div key={index} data-print-label-row>{t('annotationGroup.printLegendEntry', { name: group.name, members: group.members.join(t('isoschizomerSeparator')) })}</div>)}
    </div>}
  </div>;
}
