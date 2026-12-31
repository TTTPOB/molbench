import React from 'react';
import { useProjectSelector, useDocumentViewport, useProjectView, useSelectionActions, type DocumentViewport, type SelectionActions } from './WorkbenchViewContext';
import type { DisplaySettings, ViewSelection } from '@molbench/core/editor/viewTypes';
import { useEnzymeCatalog } from '../providers/EnzymeCatalogContext';
import ProcessLinearMap from '../editor/maps/ProcessLinearMap';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import CircularMapCanvas from '../editor/maps/CircularMapCanvas';
import { useEditorContextMenu } from '../editor/EditorContextMenu';
import OverhangsDisplay from './OverhangsDisplay';
import getTransformCoords from '@molbench/utils/transformCoords';
import { projectSequencePrimers } from '@molbench/core/document/projectGraph';

const empty = {};
const subscribeEmpty = () => () => {};
const emptySnapshot = () => 0;

function ProcessCircularMap({ molecule, sequenceId, selection, view, onChange, onFinished, onPending }: Pick<React.ComponentProps<typeof CircularMapCanvas>, 'molecule' | 'selection'> & { sequenceId: Parameters<SelectionActions['onMaterialSelectionChange']>[0];
  view: ReturnType<DocumentViewport['getDocumentViewState']>;
  onChange: SelectionActions['onMaterialSelectionChange'];
  onFinished: SelectionActions['onMaterialSelectionFinished'];
  onPending: SelectionActions['onSelectionPendingChange'];
}) {
  const { catalog } = useEnzymeCatalog(), groups = useEnzymeGroups();
  React.useLayoutEffect(() => { view?.prepareMaterial(sequenceId); }, [view, sequenceId]);
  const camera = view?.read('camera', 'process', sequenceId) ?? empty;
  const display: DisplaySettings = view?.read('display', 'process', sequenceId) ?? empty;
  const menu = useEditorContextMenu(() => ({ molecule, sequenceId, selection, readOnly: true, copyOptions: display.copyOptions, linkView: 'process' }));
  return <>
    <CircularMapCanvas molecule={molecule} sequenceId={sequenceId} width={300} height={300} fitToContent
      selection={selection} camera={camera} display={display} catalog={catalog.byName} enzymeGroups={groups} showControls={!!view}
      onInteractionStart={() => view?.beginInteraction(sequenceId)}
      onCameraChange={(value, intent) => view?.write('camera', value, intent, 'process', sequenceId)}
      onSelectionChange={(value, intent) => onChange?.(sequenceId, value, intent)}
      onSelectionFinished={value => onFinished?.(sequenceId, value)} onSelectionPendingChange={onPending}
      onCopySelection={menu.copy}
      onContextMenu={({ boundary, ...context }) => menu.open({ ...context, boundary: { position: boundary } })} />
    {menu.element}
  </>;
}

function SequenceEditor({ sequenceId }: { sequenceId: number }) {
  const { getDocumentViewState } = useDocumentViewport();
  const { getConfirmedSequenceData, getMaterialDisplayName } = useProjectView();
  const { onMaterialSelectionChange, onMaterialSelectionFinished, onSelectionPendingChange } = useSelectionActions();
  const view = getDocumentViewState();
  React.useSyncExternalStore(view?.subscribe ?? subscribeEmpty, view?.getSnapshot ?? emptySnapshot, emptySnapshot);
  const strategy = useProjectSelector(cloning => cloning);
  const sequence = strategy.sequences.find(item => item.id === sequenceId);
  const data = getConfirmedSequenceData(sequenceId);
  if (!data) throw new Error('Recorded material map requires its sequence data');
  if (!Array.isArray(data.features)) throw new Error('Recorded material projection requires its feature array');
  const features = data.features;
  const { sources, primers: libraryPrimers } = strategy;
  const primers = React.useMemo(() => projectSequencePrimers({ sources, primers: libraryPrimers }, sequenceId, data),
    [sources, libraryPrimers, sequenceId, data]);
  const name = getMaterialDisplayName(sequenceId);
  const seq = React.useMemo(() => {
    const copy = structuredClone({ ...data, features });
    copy.name = name;
    copy.features = copy.features.filter(feature => feature.type !== 'source');
    copy.primers = primers;
    return copy;
  }, [data, features, primers, name]);
  const sharedSelection = view?.read('selection') ?? null;
  const selectedRegion = React.useMemo<ViewSelection | null>(() => {
    if (sharedSelection?.sequenceId === sequenceId) return sharedSelection;
    const source = strategy.sources.find(item => item.id === sharedSelection?.sequenceId);
    if (!source || sharedSelection?.location?.parts.length !== 1 || !sharedSelection.location.parts[0].span) return null;
    const parents = source.input.map(({ sequence }) => getConfirmedSequenceData(sequence));
    const product = getConfirmedSequenceData(source.id);
    if (!product) throw new Error('Selected material coordinate projection requires its product');
    const mapped = getTransformCoords(source, parents, product.sequence.length)(sharedSelection.location.parts[0].span, sequenceId);
    return mapped ? { sequenceId, location: { operator: 'join', parts: [{ span: mapped, strand: 0 }] }, boundary: null } : null;
  }, [sharedSelection, strategy, sequenceId, getConfirmedSequenceData]);

  return <div>
    {seq.circular ? <ProcessCircularMap molecule={seq} sequenceId={sequenceId} selection={selectedRegion} view={view}
      onChange={onMaterialSelectionChange} onFinished={onMaterialSelectionFinished} onPending={onSelectionPendingChange} />
      : <ProcessLinearMap molecule={seq} sequenceId={sequenceId} selection={selectedRegion} />}
    <OverhangsDisplay sequenceData={seq} sequence={sequence} />
  </div>;
}

export default React.memo(SequenceEditor);
