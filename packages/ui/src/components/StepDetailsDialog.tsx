import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useSelector } from 'react-redux';
import { Alert, Box, Button, IconButton, Link, Typography } from '@mui/material';
import EntityTypeIcon from './EntityTypeIcon';
import ProjectReferenceStatus from './ProjectReferenceStatus.tsx';
import { MaterialNodeContext } from './MaterialNodeContext.ts';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { sourceDisplayName } from './sources/sourceDisplayName';
import { isEqual } from 'lodash-es';
import WorkbenchDialog from './dialogs/WorkbenchDialog';
import CloningSchematic from './cloningSchematic/CloningSchematic';
import MaterialActions from './MaterialActions';
import StepProductEnds from './StepProductEnds';
import FinishedSource from './sources/FinishedSource';
import MaterialDangerZone from './sources/MaterialDangerZone';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { WorkbenchView } from './WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { Project } from '@molbench/protocol/schema';
import { stepDetails } from './processGraphDetails';
import './StepDetailsDialog.css';

// Display order of the recorded input roles, not a biological judgment: PCR
// records [forward primer, template, reverse primer], assemblies record fragments.
type Details = ReturnType<typeof stepDetails>;
type Translate = ReturnType<typeof useTranslation>['t'];
type SchematicInputProps = NonNullable<React.ComponentProps<typeof CloningSchematic>['inputProps']>;
type InputId = Parameters<SchematicInputProps>[0];
type InputProps = (id: InputId, name: string, map?: boolean) => Pick<React.HTMLAttributes<HTMLElement>, 'aria-label' | 'onClick' | 'onKeyDown' | 'role' | 'tabIndex'>;
type SequenceId = Parameters<WorkbenchView['openSource']>[0];
interface StepDetailsDialogProps {
  sourceId: SequenceId; name: string; method: React.ReactNode;
  statuses: { key: string; tone: string; label: React.ReactNode }[];
  failed?: boolean; error?: React.ReactNode; onClose?: () => void;
}
const roleOrder: (keyof typeof roleLabelKeys)[] = ['template', 'forwardPrimer', 'reversePrimer', 'primer', 'fragment'];

const roleLabelKeys = {
  template: 'ui:template_sequence',
  forwardPrimer: 'ui:forward_primer',
  reversePrimer: 'ui:reverse_primer',
  primer: 'ui:primer',
  fragment: 'ui:processGraph.fragment',
};

const paramLabelKeys = {
  enzymes: 'ui:processGraph.paramEnzymes',
  minimalAnnealing: 'ui:processGraph.paramMinimalAnnealing',
  minimalHomology: 'ui:processGraph.paramMinimalHomology',
  reactionType: 'ui:processGraph.paramReactionType',
  recombinases: 'ui:processGraph.paramRecombinases',
  assemblyOrder: 'ui:processGraph.paramAssemblyOrder',
};

function paramText(t: Translate, param: Details['params'][number]) {
  if (param.id === 'assemblyOrder') {
    return param.value.map((fragment, index) => `${index + 1}. ${fragment.name}`
      + (fragment.reverseComplemented ? ` (${t('ui:processGraph.reverseComplemented')})` : '')).join(' → ');
  }
  if (param.id === 'minimalAnnealing' || param.id === 'minimalHomology') {
    return t('ui:processGraph.lengthBp', { length: param.value });
  }
  return String(param.value);
}

function Section({ title, className, children }: React.PropsWithChildren<{ title: React.ReactNode; className: string }>) {
  return <section className={className}>
    <h3 className="cloning-node-dialog-section-title">{title}</h3>
    {children}
  </section>;
}

// One glance at what went in and what came out. Inputs stay in recorded order,
// the product keeps length, topology and the two ends a linear product shows.
function Summary({ t, details, product, inputProps, sequenceId, sequenceData }: { t: Translate; details: Details; product: NonNullable<Details['product']>; inputProps: InputProps; sequenceId: SequenceId; sequenceData: React.ComponentProps<typeof StepProductEnds>['sequenceData'] }) {
  const { params } = details;
  const inputs = details.inputs.filter(item => !item.isPrimer);
  const hasInputs = inputs.length > 0;
  return <section className="cloning-node-dialog-summary" aria-label={t('ui:processGraph.inputsToProduct')}>
    {hasInputs && <>
      <div className="cloning-node-dialog-summary-column">
        <div className="cloning-node-dialog-summary-label">{t(inputs.length === 1 && inputs[0].role === 'template' ? 'ui:template_sequence' : 'ui:processGraph.inputsShort')}</div>
        <ul className="cloning-node-dialog-summary-list">
          {inputs.map(item => <li className="step-input-summary" key={`${item.id}-${item.index}`}>
            <div className="cloning-node-dialog-summary-name">
              <Link component="button" type="button" className="step-input-detail-name" {...inputProps(item.id, item.name)}>{item.name}</Link>
            </div>
            {item.length !== null && item.length !== undefined
              && <span className="cloning-node-dialog-value">{t(item.isPrimer ? 'ui:processGraph.lengthNt' : 'ui:processGraph.lengthBp', { length: item.length })}</span>}
            {item.retained && <div className="step-retained-range">{t(item.retained.length === item.length
              ? 'ui:stepFacts.retainedCoordinates' : 'ui:stepFacts.retainedRange', item.retained)}
              {item.retained.wrap && <span> · {t('ui:cloningSchematic.wrapsOrigin')}</span>}
            </div>}
          </li>)}
        </ul>
      </div>
      <span className="cloning-node-dialog-summary-arrow" aria-hidden="true">→</span>
    </>}
    <div className="cloning-node-dialog-summary-column">
      <div className="cloning-node-dialog-summary-label">{t('ui:processGraph.productTitle')}</div>
      <ul className="cloning-node-dialog-summary-list">
        <li>
          <span>{t('ui:length')}</span>
          <span className="cloning-node-dialog-value">{t('ui:processGraph.lengthBp', { length: product.length })}</span>
        </li>
        <li>
          <span>{t('ui:processGraph.topology')}</span>
          <span className="cloning-node-dialog-value">
            {product.circular ? t('ui:processGraph.topologyCircular') : t('ui:processGraph.topologyLinear')}
          </span>
        </li>
        {!product.circular && <StepProductEnds sequenceId={sequenceId} sequenceData={sequenceData} />}
      </ul>
    </div>
    {params.length > 0 && <div className="cloning-node-dialog-summary-column cloning-node-dialog-summary-params">
      <div className="cloning-node-dialog-summary-label">{t('ui:processGraph.keyParams')}</div>
      <ul className="cloning-node-dialog-summary-list">
        {params.map(param => <li key={param.id}>
          <span>{t(paramLabelKeys[param.id])}</span>
          <span className="cloning-node-dialog-param-value">{paramText(t, param)}</span>
        </li>)}
      </ul>
    </div>}
  </section>;
}

// Roles are the navigation layer: every material that is still a graph node opens
// in the sequence editor. Primers are library records, so they stay plain text.
function InputRoles({ t, inputs, primers, onOpen }: { t: Translate; inputs: Details['inputs']; primers: Details['primers']; onOpen: (id: InputId) => void }) {
  const primerById = new Map(primers.map(primer => [primer.id, primer]));
  const groups = roleOrder
    .map(role => ({ role, items: inputs.filter(item => item.isPrimer && item.role === role) }))
    .filter(group => group.items.length > 0);
  return <Section title={t('ui:primers')} className="cloning-node-dialog-section">
    <dl className="cloning-node-dialog-inputs">
      {groups.map(group => <div className="cloning-node-dialog-input-row" key={group.role}>
        <dt className="cloning-node-dialog-role">{t(roleLabelKeys[group.role])}</dt>
        <dd className="cloning-node-dialog-materials">
          {group.items.map(item => {
            const primer = primerById.get(item.id);
            if (!primer) {
              return <Button key={`${item.id}-${item.index}`} variant="text" size="small" className="cloning-node-dialog-material"
                aria-label={t('ui:processGraph.openInput', { name: item.name })}
                onClick={() => onOpen(item.id)}>{item.name}</Button>;
            }
            return <div className="cloning-node-dialog-primer" key={`${item.id}-${item.index}`}>
              <span className="cloning-node-dialog-material-name">{item.name}</span>
              <span className="cloning-node-dialog-binding">{t('ui:processGraph.lengthNt', { length: primer.length })}</span>
              {primer.sequence && <span className="cloning-node-dialog-sequence">{primer.sequence}</span>}
              {primer.binding && <span className="cloning-node-dialog-binding">
                {t('ui:processGraph.primerBinding', { material: primer.binding.name, location: primer.binding.location })}
              </span>}
              {primer.tail != null && <span className="cloning-node-dialog-binding">{primer.tail
                ? t('ui:stepFacts.primerTail', { length: primer.tail.length, sequence: primer.tail }) : t('ui:cloningSchematic.noTail')}</span>}
            </div>;
          })}
        </dd>
      </div>)}
    </dl>
  </Section>;
}

/**
 * Details of one recorded step: method and status at the top, the step summary in
 * the middle, named actions below and deletion last. Every fact is read from the
 * recorded project; nothing here runs analysis or edits the graph.
 */
function StepDetailsDialog({ sourceId: initialId, name, method, statuses, failed, error, onClose }: StepDetailsDialogProps) {
  const [navigation, setNavigation] = React.useState([initialId]);
  const sourceId = navigation[navigation.length - 1];
  const contentRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const content = contentRef.current?.closest('.MuiDialogContent-root');
    if (content) content.scrollTop = 0;
  }, [sourceId]);
  const { t } = useTranslation('ui');
  const {
    onSelectSequence, onNavigateView, openSource, openReplacement, getConfirmedSequenceData, getMaterialDisplayName, getScheme, getHasDraft, getBusy,
  } = useWorkbenchView();
  const scheme = getScheme(), hasDraft = getHasDraft(), busy = getBusy();
  const source = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning.sources.find(item => item.id === sourceId), isEqual);
  const materialActions = React.useContext(MaterialNodeContext);
  const reference = source?.project_reference;
  const observation = reference && materialActions?.references?.find(item => item.sourceId === sourceId);
  const location = observation?.location;
  const rootId = location?.rootId ?? reference?.rooted?.root_id;
  const rootLabel = (rootId && materialActions?.referenceRootLabels?.get(rootId)) ?? location?.rootLabel ?? reference?.rooted?.root_label;
  const referencePath = location?.path ?? reference?.rooted?.rel_path ?? reference?.relative_path;
  const primers = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning.primers, isEqual);
  const confirmed = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning);
  const recipe = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning.replayRecipes?.[sourceId], isEqual);
  const sequenceType = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning.sequences.find(item => item.id === sourceId)?.type);
  const sourceNames = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => Object.fromEntries(state.cloning.sources.map(item => [item.id, item.output_name])), isEqual);
  const mainSequenceId = useSelector((state: { cloning: ProjectSnapshotData & Pick<Project, 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } }) => state.cloning.mainSequenceId);
  const [feedback, setFeedback] = React.useState<{ severity: 'error'; message: string } | null>(null);
  const completed = Boolean(sequenceType) && sequenceType !== 'TemplateSequence';
  const isMain = mainSequenceId === sourceId;

  const nameOf = React.useCallback((id: Parameters<NonNullable<Parameters<typeof stepDetails>[0]['nameOf']>>[0]) => {
    if (id == null) return `#${id}`;
    const primer = primers?.find(item => item.id === id);
    if (primer?.name) return primer.name;
    const cachedName = getConfirmedSequenceData(id)?.name;
    const type = confirmed.sequences.find(item => item.id === id)?.type;
    if (type && type !== 'TemplateSequence') return getMaterialDisplayName?.(id) || cachedName || `#${id}`;
    return sourceNames?.[id] || cachedName || `#${id}`;
  }, [primers, confirmed, sourceNames, getConfirmedSequenceData, getMaterialDisplayName]);

  const details = React.useMemo(() => (source
    ? stepDetails({ source, product: getConfirmedSequenceData(sourceId), readMolecule: getConfirmedSequenceData, primers, recipe, nameOf })
    : null), [source, sourceId, primers, recipe, nameOf, getConfirmedSequenceData]);

  // A tiny, in-dialog stack only: browsing a recorded input never selects a graph
  // node or changes the canvas, and unmounting on Close clears the stack.
  const openInputDetails = React.useCallback((id: InputId) => {
    if (id == null) return;
    setFeedback(null);
    setNavigation(previous => previous[previous.length - 1] === id ? previous : [...previous, id]);
  }, []);
  const back = () => { setFeedback(null); setNavigation(previous => previous.slice(0, -1)); };
  const inputProps = React.useCallback<InputProps>((id, inputName, map = false) => ({
    // Maps contain annotation controls; their clicks must not navigate away.
    ...(map ? { role: 'group', tabIndex: 0 } : {}),
    'aria-label': t('ui:stepFacts.openInputDetails', { name: inputName }),
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      if (map && event.target instanceof Element && event.target.closest('button, a, [role="button"]')) return;
      event.stopPropagation(); openInputDetails(id);
    },
    ...(map ? { onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.target === event.currentTarget && event.key === 'Enter') {
        event.preventDefault(); event.stopPropagation(); openInputDetails(id);
      }
    } } : {}),
  }), [t, openInputDetails]);
  const currentName = sourceId === initialId ? name : nameOf(sourceId);
  const currentStatuses = sourceId === initialId ? statuses : [
    scheme?.target?.status === 'resolved' && scheme.target.sequenceId === sourceId && { key: 'target', tone: 'target', label: t('ui:processGraph.finalTarget') },
    scheme?.pending?.includes(sourceId) && { key: 'pending', tone: 'pending', label: t('ui:processGraph.pendingRecompute') },
    !scheme?.pending?.includes(sourceId) && scheme?.kept?.includes(sourceId) && { key: 'kept', tone: 'kept', label: t('ui:processGraph.keptCurrentVersion') },
    !completed && { key: 'unfinished', tone: 'unfinished', label: t('ui:processGraph.unfinishedStep') },
  ].flatMap(status => status ? [status] : []);
  // Explicit editor navigation remains a separate action that closes the dialog.
  const navigateToEditor = (id: InputId) => {
    if (id == null) return;
    onClose?.();
    onSelectSequence?.(id);
    onNavigateView?.('sequence');
  };

  const openStepEditor = () => {
    setFeedback(null);
    Promise.resolve(openSource?.(sourceId)).then(() => onClose?.()).catch(failure => {
      setFeedback({ severity: 'error', message: t('ui:processGraph.editStepFailed', { message: failure?.message || '' }) });
    });
  };

  const reportDeleteError = (failure: Error) => {
    setFeedback({ severity: 'error', message: failure?.message || '' });
  };

  return <>
    <WorkbenchDialog open closeOnBackdrop title={`#${sourceId} ${currentName}`}
      leadingAction={navigation.length > 1 && <IconButton size="small" sx={{ ml: 1 }} aria-label={t('ui:stepFacts.backDetails', { name: nameOf(navigation[navigation.length - 2]) })} onClick={back}><ArrowBackIcon fontSize="small" /></IconButton>}
      onClose={onClose} maxWidth="lg"
      actions={details && <footer className="step-dialog-footer">
        <div className="cloning-node-dialog-actions">
          <MaterialDangerZone sourceId={sourceId} onDeleted={onClose} onError={reportDeleteError} />
          <MaterialActions id={sourceId} completed={completed} onEditStep={openStepEditor}
            editStepDisabledReason={reference ? t('collab:projectReferences.noEditableStep') : undefined}
            replacementDisabled={hasDraft || busy} onReplaceMaterial={!reference && openReplacement ? () => { onClose?.(); openReplacement(sourceId); } : undefined} />
          {completed && <div className="cloning-node-dialog-primary">
            <Button variant={reference && observation?.direct === 'changed' ? 'text' : 'contained'} size="small" onClick={() => navigateToEditor(sourceId)}>
              {t('ui:processGraph.openInEditor')}
            </Button>
          </div>}
        </div>
      </footer>}>
      {details && <div className="cloning-node-dialog" ref={contentRef}>
        <div className="cloning-node-dialog-meta">
          {reference ? <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: .75, minWidth: 0 }}>
              <EntityTypeIcon type="reference" />
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{[rootLabel, referencePath].filter(Boolean).join(' / ')}</Typography>
            </Box>
            <ProjectReferenceStatus observation={observation} showLabel />
            {materialActions?.renderReferenceActions?.(sourceId, observation, () => onClose?.())}
          </Box> : <span className="cloning-node-dialog-method" data-testid="step-details-method">{sourceId === initialId ? method : sourceDisplayName(source?.type, { source, readMolecule: getConfirmedSequenceData })}</span>}

          <ul className="cloning-node-dialog-statuses">
            {currentStatuses.map(status => <li key={status.key} data-tone={status.tone}>{status.label}</li>)}
            {isMain && <li data-tone="main">{t('ui:processGraph.mainSequence')}</li>}
          </ul>
        </div>
        {sourceId === initialId && failed && <Alert severity="error" className="cloning-node-dialog-error">{error}</Alert>}
        {feedback && <Alert severity={feedback.severity} className="cloning-node-dialog-error">{feedback.message}</Alert>}
        <figure className="cloning-node-dialog-schematic">
          <CloningSchematic sourceId={sourceId} detailsContext inputProps={inputProps} />
        </figure>
        {details.product && details.inputs.length > 0 && <Summary t={t} details={details} product={details.product} inputProps={inputProps} sequenceId={sourceId} sequenceData={getConfirmedSequenceData(sourceId) ?? undefined} />}
        {details.primers.length > 0 && <InputRoles t={t} inputs={details.inputs} primers={details.primers} onOpen={navigateToEditor} />}
        {completed && !details.inputs.length && !reference && <Section title={t('ui:processGraph.recordedOperation')} className="cloning-node-dialog-section">
          <div className="cloning-node-dialog-record"><FinishedSource sourceId={sourceId} /></div>
        </Section>}
      </div>}
    </WorkbenchDialog>
  </>;
}

export default React.memo(StepDetailsDialog);
