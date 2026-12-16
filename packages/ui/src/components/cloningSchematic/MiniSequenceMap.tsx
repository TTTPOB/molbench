import CircularMapCanvas from '../../editor/maps/CircularMapCanvas.tsx';
import RecordedLinearMap from '../../editor/maps/RecordedLinearMap.tsx';
import React from 'react';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { Location } from '@molbench/protocol/schema';
import { useSelector } from 'react-redux';
import { projectSequencePrimers, type recordedStepMapUsage } from '@molbench/core/document/projectGraph';
import type { MapHighlight } from '@molbench/core/editor/types';
import type { RecordedMapCut } from '@molbench/core/editor/cutsites';
import type { CloningProjectionState } from '../../state/cloning';
import { useWorkbenchView } from '../WorkbenchViewContext';
import './MiniSequenceMap.css';

const noRanges: readonly never[] = [];
const noUsage: ReturnType<typeof recordedStepMapUsage> = { primerIds: [], enzymeNames: [], sourceIds: [] };

// Only the layers this map shows are switched on. Features carry the material's
// own facts; recorded primers and cut sites come in through the sequence data.
function mapVisibility({ compact, hasCutsites }: { compact: boolean; hasCutsites: boolean }) {
  return {
    features: true,
    axis: true,
    primers: true,
    cutsites: hasCutsites,
    cutsitesInSequence: false,
    warnings: false,
    parts: false,
    translations: false,
    orfs: false,
    orfTranslations: false,
    cdsFeatureTranslations: false,
    sequence: false,
    reverseSequence: false,
    axisNumbers: !compact,
    fivePrimeThreePrimeHints: !compact,
  };
}

export interface MiniSequenceMapProps {
  sequenceId?: number | null;
  highlights?: readonly MapHighlight[];
  arcs?: readonly MapHighlight[];
  markers?: readonly RecordedMapCut[] | null;
  usage?: ReturnType<typeof recordedStepMapUsage>;
  overviewLabels?: boolean;
  compact?: boolean;
  width?: number;
  height?: number;
  className?: string;
}

/**
 * One material on a small, read-only map built from the recorded projection.
 * `highlights` (or the explicit `arcs`) are drawn by the view's selection bands,
 * `markers` are recorded cut sites; primers come only from the shared main-editor projection.
 * A numeric `height` fixes the outer box.
 */
function MiniSequenceMap(props: MiniSequenceMapProps) {
  const { getConfirmedSequenceData, getMaterialDisplayName } = useWorkbenchView();
  const project = useSelector((state: { cloning: CloningProjectionState }) => state.cloning);
  return <ProjectMiniSequenceMap {...props} project={project} readMolecule={getConfirmedSequenceData} nameOf={getMaterialDisplayName} />;
}

export function ProjectMiniSequenceMap({
  sequenceId, highlights = noRanges, arcs, markers, usage = noUsage,
  overviewLabels, compact = false, width, height, className, project: { primers, sources },
  readMolecule: getConfirmedSequenceData, nameOf: getMaterialDisplayName,
}: MiniSequenceMapProps & {
  project: Pick<CloningProjectionState, 'primers' | 'sources'>;
  readMolecule: ReturnType<typeof useWorkbenchView>['getConfirmedSequenceData'];
  nameOf: ReturnType<typeof useWorkbenchView>['getMaterialDisplayName'];
}) {
  const data = sequenceId == null ? null : getConfirmedSequenceData(sequenceId);
  const name = data && sequenceId != null ? getMaterialDisplayName(sequenceId) : undefined;
  const sequenceData = React.useMemo(() => {
    // Project maps use the confirmed material projection.
    if (sequenceId == null || !data || typeof data.sequence !== 'string'
      || !Array.isArray(data.features)) return null;
    const copy = structuredClone({ ...data, features: data.features,
      cutsites: Object.values(data.cutsites || {}).filter(site => !usage?.enzymeNames || typeof site.name === 'string' && usage.enzymeNames.includes(site.name)) });
    copy.name = name;
    copy.primers = projectSequencePrimers({ primers, sources }, sequenceId, data, usage);
    copy.features = (copy.features || []).filter(feature => feature && feature.type !== 'source'
      && (feature.type !== 'primer_bind' || feature.primerId != null && usage.primerIds.includes(feature.primerId)));
    copy.parts = [];
    copy.translations = [];
    copy.orfs = [];
    copy.warnings = [];
    return copy;
  }, [data, sequenceId, name, sources, primers, usage]);

  const recordedCutsites = React.useMemo(() => markers == null ? undefined : markers.filter(marker => !usage?.enzymeNames || usage.enzymeNames.includes(marker.label)), [markers, usage]);

  if (!sequenceData || sequenceId == null) return null;
  return <MiniSequenceMapView molecule={sequenceData} sequenceId={sequenceId} highlights={highlights} arcs={arcs} markers={recordedCutsites} overviewLabels={overviewLabels} compact={compact} width={width} height={height} className={className} />;
}

/** Map-only molecule from indexed annotations, which carry no ids; the map keys its glyphs by id. */
export function annotationMapMolecule({ length, circular, name, features }: { length: number; circular: boolean; name: string; features: readonly { name: string; type: string; location: Location }[] }): SequencedMolecule {
  return { sequence: '', noSequence: true, size: length, circular, name, extraLines: [], features: features.map((feature, id) => ({ ...feature, id })) };
}

/** Read-only map presentation shared by recorded project facts and indexed library records. */
export function MiniSequenceMapView({ molecule: sequenceData, sequenceId = 'indexed', highlights = noRanges, arcs, markers: recordedCutsites, overviewLabels, compact = false, width, height, className }: Omit<MiniSequenceMapProps, 'sequenceId' | 'usage'> & { molecule: SequencedMolecule; sequenceId?: number | string }) {
  const host = React.useRef<HTMLDivElement>(null);
  const readWidth = React.useCallback((element: HTMLDivElement) => ({ width: width || element.clientWidth, height: 0 }), [width]);
  const measured = useSettledSize(host, 'width', readWidth);
  const fixedHeight = typeof height === 'number' && Number.isFinite(height) ? Math.max(24, Math.round(height)) : null;

  const mapCutsites = recordedCutsites ?? Object.values(sequenceData.cutsites ?? {});
  const mapWidth = Math.max(40, Math.floor(measured.width || width || (compact ? 160 : 320)));
  // A circular map defaults to a square canvas. A linear map only needs the height its own
  // feature rows and ruler take: a fixed taller box leaves an empty band above them.
  const circular = Boolean(sequenceData?.circular);
  const mapHeight = fixedHeight === null ? mapWidth : fixedHeight;
  const boxStyle = fixedHeight !== null ? { height: fixedHeight + 'px' } : undefined;
  return (
    <div className={['mini-sequence-map', className].filter(Boolean).join(' ')} ref={host}
      data-sequence-id={sequenceId} data-compact={compact || undefined}
      style={boxStyle}>
      <div className="cs-map-canvas">
        {circular ? <CircularMapCanvas molecule={sequenceData} sequenceId={sequenceId} width={mapWidth} height={mapHeight}
          analyze={false} showControls={false} hideName fitToContent
          highlights={arcs || highlights} recordedCutsites={recordedCutsites ?? undefined}
          display={{ annotationVisibility: mapVisibility({ compact, hasCutsites: mapCutsites.length > 0 }),
            annotationLabelVisibility: compact ? { features: false, primers: true } : undefined,
            showCicularViewInternalLabels: true, overviewLabels }} /> : <RecordedLinearMap molecule={sequenceData} width={mapWidth} compact={compact} recordedCutsites={recordedCutsites ?? noRanges} highlights={arcs || highlights} />}
      </div>
      <LayoutSkeleton shape={circular ? 'ring' : 'line'} visible={measured.pending} />
    </div>
  );

}

export default React.memo(MiniSequenceMap);
