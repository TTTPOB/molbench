import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useSelector } from 'react-redux';
import { Box, Button, IconButton, Tooltip } from '@mui/material';
import EntityTypeIcon from './EntityTypeIcon';
import ProjectReferenceStatus from './ProjectReferenceStatus.tsx';

import AddIcon from '@mui/icons-material/Add';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { isEqual } from 'lodash-es';
import { recordedStepMapUsage } from '@molbench/core/document/projectGraph';
import { sourceDisplayName } from './sources/sourceDisplayName';
import MiniSequenceMap from './cloningSchematic/MiniSequenceMap';
import { NODE_INNER_WIDTH } from './cloningGraphLayout';
import StepDetailsDialog from './StepDetailsDialog';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { WorkbenchView } from './WorkbenchViewContext';
import type { Source } from '@molbench/protocol/schema';
import type { colored } from './cloningSchematic/schematicHighlight';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { MaterialNodeContext } from './MaterialNodeContext';
import './CloningGraph.css';

type StepProps = React.ComponentProps<typeof StepDetailsDialog>;
type CardState = { cloning: ProjectSnapshotData & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } };
interface NetworkNodeProps {
  sourceId: StepProps['sourceId']; onOpenDetails: (sourceId: StepProps['sourceId']) => void;
  schematicHeight?: number; highlightColor?: string | null; outlineColor?: string | null;
  highlightRanges?: ReturnType<typeof colored>;
}
const stop = (event: React.SyntheticEvent) => event.stopPropagation();
const hasIntersectionObserver = typeof IntersectionObserver !== 'undefined';

// Every card in a large project would otherwise build its plasmid map on open.
// The map is mounted only once the card comes close to the viewport; jsdom has no
// IntersectionObserver, so tests and non-visual renderers mount it immediately.
function useNearViewport(ref: React.RefObject<HTMLElement>, enabled: boolean) {
  const [near, setNear] = React.useState(!enabled || !hasIntersectionObserver);
  React.useEffect(() => {
    if (!enabled || near || !hasIntersectionObserver) return undefined;
    const element = ref.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: '240px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, near, ref]);
  return near;
}

const noEnzymes: string[] = [];

// The enzymes the step itself records: a digest names one per cut end (left then
// right), a one-pot restriction-ligation names its whole list. Other steps record
// no enzyme at this level, so the method line stays unchanged for them.
function recordedEnzymes(source: Source) {
  if (source.type === 'RestrictionEnzymeDigestionSource') {
    return [...new Set([source.left_edge?.enzyme, source.right_edge?.enzyme]
      .filter((enzyme): enzyme is string => !!enzyme))];
  }
  if (source.type === 'RestrictionAndLigationSource') {
    return [...new Set((source.restriction_enzymes || []).filter((enzyme): enzyme is string => !!enzyme))];
  }
  return noEnzymes;
}

function useSourceCardInfo(sourceId: StepProps['sourceId']) {
  const { getConfirmedSequenceData, getMaterialDisplayName } = useWorkbenchView();
  return useSelector((state: CardState) => {
    return sourceCardInfo(state.cloning, sourceId, getConfirmedSequenceData, getMaterialDisplayName);
  }, isEqual);
}

export function sourceCardInfo(project: Pick<ProjectSnapshotData, 'sources' | 'sequences'>,
  sourceId: number, getConfirmedSequenceData: WorkbenchView['getConfirmedSequenceData'], getMaterialDisplayName: WorkbenchView['getMaterialDisplayName']) {
  const source = project.sources.find(item => item.id === sourceId);
  if (!source) return null;
  const sequence = project.sequences.find(item => item.id === sourceId);
  const completed = !!sequence && sequence.type !== 'TemplateSequence';
  const cached = completed ? getConfirmedSequenceData(sourceId) : null;
  return {
    type: source.type,
    method: source.type ? sourceDisplayName(source.type, { source, readMolecule: getConfirmedSequenceData }) : null,
    inputCount: (source.input || []).length,
    completed,
    name: getMaterialDisplayName(sourceId),
    length: cached?.sequence?.length ?? null,
    enzymes: recordedEnzymes(source),
  };
}

// One compact card per material. The retained card actions are the existing graph
// entries: select in the main editor, open the recorded step summary, and extend
// completed materials. The summary dialog is the only place that lists
// the recorded inputs, parameters and product.
function NetworkNode({ sourceId, onOpenDetails, schematicHeight = 0, highlightColor = null, outlineColor = null, highlightRanges, readOnly = false }: NetworkNodeProps & { readOnly?: boolean }) {
  const { t } = useTranslation('ui');
  const actions = React.useContext(MaterialNodeContext);
  const { getScheme, onSelectSequence, openOperationTask, getHasDraft } = useWorkbenchView();
  const scheme = getScheme();
  const info = useSourceCardInfo(sourceId);
  const { getConfirmedSequenceData } = useWorkbenchView();
  const mapUsage = useSelector((state: CardState) => recordedStepMapUsage(state.cloning, sourceId, getConfirmedSequenceData(sourceId)?.ligation), isEqual);
  const mainSequenceId = useSelector((state: CardState) => state.cloning.mainSequenceId);
  if (!info) return null;

  const isTarget = scheme?.target?.status === 'resolved' && scheme.target.sequenceId === sourceId;
  const isPending = Boolean(scheme?.pending?.includes(sourceId));
  const isKept = Boolean(scheme?.kept?.includes(sourceId));
  const isUnfinished = Boolean(scheme?.unfinished?.includes(sourceId)) || !info.completed;
  const failed = actions?.failedSourceId === sourceId;
  const selected = mainSequenceId === sourceId;
  const canOpenMenu = !!actions?.onContextMenu;

  const statuses = [
    isTarget && { key: 'target', tone: 'target', label: t('ui:processGraph.cardFinal'), title: t('ui:processGraph.finalTarget') },
    isPending && { key: 'pending', tone: 'pending', label: t('ui:processGraph.cardPending'), title: t('ui:processGraph.pendingRecompute') },
    !isPending && isKept && { key: 'kept', tone: 'kept', label: t('ui:processGraph.cardKept'), title: t('ui:processGraph.keptCurrentVersion') },
    isUnfinished && { key: 'unfinished', tone: 'unfinished', label: t('ui:processGraph.unfinishedStep') },
  ].filter(status => !!status);

  const canExtend = info.completed && !readOnly && !getHasDraft();
  const addDownstreamStep = (event: React.MouseEvent<HTMLElement>) => { stop(event); void openOperationTask({ method: '', inputIds: [sourceId] }).catch(() => {}); };

  return <NetworkNodeView sourceId={sourceId} info={info} statuses={statuses} selected={selected}
    failed={failed} error={actions?.error ?? undefined} onOpenDetails={onOpenDetails}
    schematicHeight={schematicHeight} highlightColor={highlightColor} outlineColor={outlineColor}
    renderMap={() => <MiniSequenceMap sequenceId={sourceId} compact width={NODE_INNER_WIDTH}
      height={schematicHeight} arcs={highlightRanges} usage={mapUsage} />}
    previewOnly={readOnly}
    onView={info.completed && !readOnly ? () => onSelectSequence?.(sourceId) : undefined}
    onMenu={canOpenMenu ? event => actions?.onContextMenu?.(event, sourceId, canExtend) : undefined}
    onExtend={canExtend ? addDownstreamStep : undefined} />;
}

export function NetworkNodeReferenceTitle({ name, sourceId, descriptionId }: { name: string; sourceId: number; descriptionId?: string }) {
  const references = React.useContext(MaterialNodeContext)?.references;
  return <Box component="span" className="cloning-node-reference-title" sx={{ display: 'flex', alignItems: 'center', gap: .75 }}>
    <span style={{ display: 'inline-flex', pointerEvents: descriptionId ? 'none' : undefined }}><EntityTypeIcon type="reference" /></span>
    <span className="cloning-node-name">{name}</span>
    <ProjectReferenceStatus observation={references?.find(reference => reference.sourceId === sourceId)} descriptionId={descriptionId} />
  </Box>;
}

interface NetworkNodeViewProps extends Omit<NetworkNodeProps, 'highlightRanges'> {
  info: NonNullable<ReturnType<typeof sourceCardInfo>>;
  statuses: { key: string; tone: string; title?: string; label: React.ReactNode }[];
  previewOnly?: boolean;
  selected?: boolean;
  failed?: boolean;
  error?: string;
  renderMap?: () => React.ReactNode;
  onView?: () => void;
  onMenu?: (event: React.MouseEvent<HTMLElement>) => void;
  onExtend?: (event: React.MouseEvent<HTMLElement>) => void;
}

/** Card geometry and dense annotation handling are shared by project and preview graphs. */
export function NetworkNodeView({ sourceId, info, statuses, previewOnly = false, selected = false, failed = false, error,
  onOpenDetails, schematicHeight = 0, highlightColor = null, outlineColor = null,
  renderMap, onView, onMenu, onExtend }: NetworkNodeViewProps) {
  const { t } = useTranslation('ui');
  const cardRef
 = React.useRef<HTMLDivElement>(null);
  const showMap = useNearViewport(cardRef, schematicHeight > 0);
  // The hover overlay marks two different roles and keeps them apart: a background
  // tint means "this card is an input of the hovered step", an outline means "this
  // card is a product of a step that uses the hovered material". Both colours ride
  // custom properties so the CSS keeps the tint light and the text readable.
  const overlayStyle = React.useMemo(() => {
    if (!highlightColor && !outlineColor) return undefined;
    const style: React.CSSProperties & { '--cloning-node-color'?: string; '--cloning-node-outline'?: string } = {};
    if (highlightColor) style['--cloning-node-color'] = highlightColor;
    if (outlineColor) style['--cloning-node-outline'] = outlineColor;
    return style;
  }, [highlightColor, outlineColor]);

  const name = info.name || t('ui:materialUnnamed');
  const method = info.method || t('ui:processGraph.noOperation');
  // The full recorded summary remains available in the tooltip.
  const enzymes = info.enzymes || noEnzymes;
  const enzymeText = enzymes.join(', ');
  const lengthText = info.length == null ? null : t('ui:processGraph.lengthBp', { length: info.length });
  const metaText = enzymes.length
    ? (info.length == null
      ? t('ui:processGraph.methodEnzymes', { method, enzymes: enzymeText })
      : t('ui:processGraph.methodEnzymesLength', { method, enzymes: enzymeText, length: info.length }))
    : (info.length == null ? method : t('ui:processGraph.methodLength', { method, length: info.length }));

  const preview = previewOnly ? t('ui:processGraph.previewSequence') : undefined;
  const openDetails = () => onOpenDetails(sourceId);
  return <div role="group" aria-label={name} className="cloning-node-group"
    data-menu={!!onMenu || undefined} data-editor={!!onView || undefined}>
    <div
      ref={cardRef}
      className="cloning-node"
      data-source-id={sourceId}
      data-schematic={schematicHeight > 0 || undefined}
      data-target={statuses.some(status => status.key === 'target') || undefined}
      data-pending={statuses.some(status => status.key === 'pending') || undefined}
      data-unfinished={statuses.some(status => status.key === 'unfinished') || undefined}
      data-replay-failed={failed || undefined}
      data-selected={selected || undefined}
      data-downstream-highlight={outlineColor ? 'true' : undefined}
      style={overlayStyle}
      role="button"
      tabIndex={0}
      aria-label={`${name} — ${preview ?? t('ui:processGraph.materialDetails')}`}
      aria-description={`#${sourceId}`}
      title={name}
      onClick={openDetails}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDetails(); }
      }}
      onContextMenuCapture={onMenu}
    >
      {info.type === 'ProjectReferenceSource' ? <NetworkNodeReferenceTitle name={name} sourceId={sourceId} />
        : <div className="cloning-node-name">{name}</div>}

      {failed
        ? <div className="cloning-node-meta" role="alert" title={error ?? undefined}>{t('ui:replay_failed')}{error}</div>
        : enzymes.length
          ? <div className="cloning-node-meta" data-testid="process-node-method" data-enzymes="true" title={metaText}>
            {/* Keep the length separate from the list so it cannot be truncated. */}
            <span data-testid="process-node-method-name" className="cloning-node-meta-method">{method}</span>
            <span data-testid="process-node-method-enzymes" className="cloning-node-meta-enzymes">{enzymeText}</span>
            {lengthText ? <span data-testid="process-node-method-length" className="cloning-node-meta-length">{lengthText}</span> : null}
          </div>
          : <div className="cloning-node-meta" data-testid="process-node-method" title={metaText}>{metaText}</div>}
      {schematicHeight > 0 && <div className="cloning-node-schematic" style={{ height: schematicHeight }} aria-hidden="true" ref={element => { if (element) element.inert = true; }}>
        {showMap && renderMap?.()}
      </div>}
      <div className="cloning-node-footer">
        <span className="cloning-node-identity">
          <span>#{sourceId}</span>
          <span className="cloning-node-details">{preview ?? t('ui:processGraph.cardDetails')}</span>
        </span>
        <span className="cloning-node-status">
          {statuses.map(status => <span key={status.key} data-tone={status.tone} title={status.title}>{status.label}</span>)}
        </span>
      </div>
    </div>
    {(onMenu || onView) && <span className="cloning-node-actions" onContextMenuCapture={onMenu} onClick={stop}>
      {onMenu && <Tooltip title={t('collab:scheme.materialActions')} placement="top" arrow><span>
        <IconButton size="small" aria-label={t('collab:scheme.materialActions')} aria-haspopup="menu" onClick={onMenu}><MoreHorizIcon fontSize="inherit" /></IconButton>
      </span></Tooltip>}
      {onView && (
        <Tooltip title={t('ui:see_sequence_in_main_editor')} placement="top" arrow>
          <Button size="small" aria-label={t('ui:see_sequence_in_main_editor')} aria-pressed={selected} onClick={onView}>
            {t('ove:editor')}
          </Button>
        </Tooltip>
      )}
    </span>}
    {onExtend && <div className="cloning-node-extend">
      <Tooltip title={t('ui:add_cloning_step')} arrow><IconButton size="small" aria-label={t('ui:add_cloning_step')} onClick={onExtend}><AddIcon fontSize="small" /></IconButton></Tooltip>
    </div>}
  </div>;
}

// The graph renders this beside (never inside) its gesture viewport. React portal
// events follow ownership, so moving ownership isolates every dialog interaction
// without maintaining a blacklist of pointer/mouse/wheel/drag handlers.
export function GraphStepDetails({ sourceId, onClose }: Pick<StepProps, 'sourceId'> & { onClose: () => void }) {
  const { t } = useTranslation('ui');
  const info = useSourceCardInfo(sourceId);
  const { getScheme } = useWorkbenchView();
  const scheme = getScheme();
  const actions = React.useContext(MaterialNodeContext);
  React.useEffect(() => { if (!info) onClose(); }, [info, onClose]);
  if (!info) return null;
  const statuses = [
    scheme?.target?.status === 'resolved' && scheme.target.sequenceId === sourceId && { key: 'target', tone: 'target', label: t('ui:processGraph.finalTarget') },
    scheme?.pending?.includes(sourceId) && { key: 'pending', tone: 'pending', label: t('ui:processGraph.pendingRecompute') },
    !scheme?.pending?.includes(sourceId) && scheme?.kept?.includes(sourceId) && { key: 'kept', tone: 'kept', label: t('ui:processGraph.keptCurrentVersion') },
    (!info.completed || scheme?.unfinished?.includes(sourceId)) && { key: 'unfinished', tone: 'unfinished', label: t('ui:processGraph.unfinishedStep') },
  ].filter(status => !!status);
  return <StepDetailsDialog sourceId={sourceId} name={info.name || t('ui:materialUnnamed')}
    method={info.method || t('ui:processGraph.noOperation')} statuses={statuses}
    failed={actions?.failedSourceId === sourceId} error={actions?.error} onClose={onClose} />;
}

export default React.memo(NetworkNode);
