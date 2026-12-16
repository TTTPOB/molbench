import { errorDisplayMessage, t } from '@molbench/i18n';
import type { EditorSource, EditorViewPanel, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import { applyCanonicalSequenceEdit } from '@molbench/utils/canonicalSequenceEdits';
import { editorPanelName, activateSequencePanel, activeSequencePanel, canSplitSequencePane, splitSequencePanel } from '@molbench/ui/config/sequenceViewPanels';
import { CoordinateError, contiguousSpan, fromDisplay, fromOve, rangeLength, toOve, validateSpan } from '@molbench/protocol/coordinates';
import { inverseFragmentSelection } from '@molbench/core/editor/fragmentSelection';
import { invertRange } from '@molbench/utils/coordinates';
import { sequenceShortcuts } from '../workspace/workbenchShortcuts.ts';
import type { SequenceMenuCommand, SequenceMenuGroup } from './NativeSequenceMenu';

type NativeEditorSource = NonNullable<ReturnType<WorkbenchView['getCurrentEditorSource']>>;
export interface SequenceToolContext {
  editorName: string; sequenceDataId?: EditorSource['sequenceId']; sequenceId: EditorSource['sequenceId'] | null;
  readOnly: boolean; disabled: boolean;
  panelsShown?: readonly (readonly EditorViewPanel[])[];
  onPanelsChange?: (panels: readonly (readonly EditorViewPanel[])[]) => unknown;
  onSelectionOrCaretChanged?: (selection: ViewSelection | null) => unknown;
  onOpenVerification?: (request: { editorName: string; sequenceId: NativeEditorSource['sequenceId'] }) => unknown;
  onOpenTool?: (id: string) => unknown;
  onFind?: () => unknown; onNewFeature?: () => unknown; onNewPrimer?: () => unknown; onPrint?: () => unknown;
}
export function sharedSequenceSelection(selection: ViewSelection | null | undefined): ViewSelection | null {
  if (selection == null) return null;
  return { ...Object.fromEntries(Object.entries(selection).filter(([, value]) => value !== undefined)),
    sequenceId: selection.sequenceId, location: selection.location ?? null, boundary: selection.boundary ?? null };
}
export const sequenceToolMenu = (panels?: SequenceToolContext['panelsShown']): SequenceMenuGroup[] => {
  const active = panels && activeSequencePanel(panels);
  const groups: SequenceMenuGroup[] = [{
  id: 'select', text: t('collab:sequenceToolCommands.select'),
  submenu: [
    { cmd: 'goTo', text: t('collab:shortcuts.goTo') },
    { cmd: 'select', text: t('collab:sequenceToolCommands.range') },
    { cmd: 'selectInverse', text: t('collab:sequenceToolCommands.invert') },
    { cmd: 'selectAll', text: t('collab:sequenceToolCommands.selectAll') },
  ],
}, { id: 'find', text: t('collab:sequenceToolCommands.find'), submenu: [{ cmd: 'find', text: t('collab:sequenceToolCommands.findSequence') }, { cmd: 'searchMaterials', text: t('collab:sequenceToolCommands.searchMaterials') }] }, {
  id: 'annotate', text: t('collab:sequenceToolCommands.annotate'), submenu: [
    { cmd: 'newFeature', text: t('collab:sequenceToolCommands.createAnnotation') },
    { cmd: 'newPrimer', text: t('collab:sequenceToolCommands.createPrimer') },
    { cmd: 'annotationList', text: t('collab:sequenceToolCommands.annotateList') },
    { cmd: 'reverseComplementSelection', text: t('collab:shortcuts.reverseComplementSelection') },
    { cmd: 'editSequenceEnds', text: t('collab:sequenceToolCommands.editEnds') },
  ],
}, { id: 'views', text: t('collab:shortcuts.views'), submenu: [
  ...['viewMap', 'viewSequence', 'toggleMapLayout', 'viewAlignments'].map(cmd => ({ cmd, text: t('collab:shortcuts.' + cmd) })),
  { cmd: 'splitView', text: active ? t('ove:viewSplit', { view: editorPanelName(active, t) || active.id }) : t('ove:splitViews.generic') },
]
}, { id: 'inspect', text: t('collab:sequenceToolCommands.inspect'), submenu: [
    { cmd: 'compareMaterials', text: t('collab:sequenceToolCommands.compare') },
    { cmd: 'openVerification', text: t('collab:sequenceToolCommands.sequencing') },
    { cmd: 'exportLocalSequence', text: t('collab:sequenceToolCommands.exportImage') },
    { cmd: 'print', text: t('collab:sequenceToolCommands.print') },
  ],
}];
  return groups.map(group => ({ ...group, submenu: group.submenu.map(item => ({ ...item,
    shortcut: sequenceShortcuts.find(key => key.id === item.cmd)?.label ?? (item.cmd === 'selectAll' ? 'Ctrl/Cmd+A' : undefined) })) }));
};

function splitCandidate({ panelsShown, onPanelsChange }: SequenceToolContext) {
  return onPanelsChange && panelsShown?.length === 1 && canSplitSequencePane(panelsShown[0])
    ? activeSequencePanel(panelsShown) : undefined;
}

const writeCommands = new Set(['newFeature', 'newPrimer', 'openVerification', 'annotationList', 'editSequenceEnds', 'reverseComplementSelection']);
export function sequenceToolsUnavailable(context: SequenceToolContext, source: EditorSource | null, write = false): string | false {
  if (context.disabled) return t('collab:sequenceToolCommands.busy');
  if (context.sequenceDataId == null || source?.sequenceId !== context.sequenceDataId) return t('collab:sequenceToolCommands.synchronizing');
  if (!source.molecule.sequence.length) return t('collab:shared.noBases');
  if (!context.onSelectionOrCaretChanged) return t('collab:sequenceToolCommands.disconnectedSelection');
  if (write && context.readOnly) return t('collab:sequenceToolCommands.readOnly');
  if (write && (context.sequenceId == null || source.sequenceId !== context.sequenceId)) return t('collab:sequenceToolCommands.materialMismatch');
  return false;
}
export function selectedSequenceSpan(selection: ViewSelection | null, source: EditorSource): { span: Span | null; error: string | false } {
  if (!selection?.location || selection.sequenceId !== source.sequenceId || !selection.location.parts.some(part => part.span)) return { span: null, error: false };
  try {
    const span = contiguousSpan(selection.location, { length: source.molecule.sequence.length, circular: !!source.molecule.circular });
    return { span, error: span ? false : t('collab:sequenceToolCommands.selectContinuousRange') };
  }
  catch (cause) { if (cause instanceof CoordinateError) return { span: null, error: errorDisplayMessage(cause) }; throw cause; }
}
export function inverseSelectionUnavailable(selection: ViewSelection | null, source: EditorSource): string | false {
  const selected = selectedSequenceSpan(selection, source);
  return selected.error || (!source.molecule.circular && selected.span && selected.span.start > 0 && selected.span.end < source.molecule.sequence.length
    ? t('collab:sequenceToolCommands.disjointSelection') : false);
}
export function parseSequenceToolRange(from: string, to: string, data: Pick<SequencedMolecule, 'sequence' | 'circular'>): { span: Span; error?: never } | { error: string; span?: never } {
  const start = Number(from), end = Number(to), length = data.sequence.length;
  if (from.trim() === '' || to.trim() === '' || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1 || start > length || end > length)
    return { error: t('collab:sequenceToolCommands.invalidCoordinates', { v1: length }) };
  if (!data.circular && start > end) return { error: t('collab:sequenceToolCommands.linearRange') };
  return { span: validateSpan(fromDisplay({ start, end }, { length, circular: !!data.circular }), { length, circular: !!data.circular }) };
}

/** One registry for the visible menu and the existing shared keyboard listener. */
export function createSequenceToolCommands({ view, getContext, getSource, openRange }: {
  view: WorkbenchView; getContext: () => SequenceToolContext; getSource: () => NativeEditorSource | null;
  openRange: (kind: 'select' | 'goTo') => void;
}): Record<string, SequenceMenuCommand> {
  const unavailable = (id: string): string | false => {
    const context = getContext(), source = getSource();
    const write = writeCommands.has(id);
    if (write && context.readOnly && view.getHasDraft()) return t('ui:navigationScope.draftReadOnly');
    const reason = sequenceToolsUnavailable(context, source, write);
    if (reason || !source) return reason;
    const selection = view.getDocumentViewState()?.read('selection') ?? null;
    if (id === 'splitView') return splitCandidate(context) ? false : t('collab:shortcuts.unavailable');
    if (id === 'selectInverse') return inverseSelectionUnavailable(selection, source);
    if ((id === 'reverseComplementSelection' || id === 'newPrimer') && source.molecule.isProtein) return t('collab:sequenceToolCommands.dnaRequired');
    if(id==='reverseComplementSelection'&&selection?.sequenceId===source.sequenceId&&selection.fragment)return t('ove:fragmentSelectionRequiresRange');
    if (id === 'reverseComplementSelection') {
      const selected = selectedSequenceSpan(selection, source);
      return selected.error || (!selected.span ? t('collab:sequenceToolCommands.selectContinuousRange') : !view.getRecordEditorEdit() ? t('collab:sequenceToolCommands.readOnly') : false);
    }
    if (id === 'openVerification' && view.getHasDraft()) return t('collab:workbenchShell.resolveDraftBeforeSequencingOpen');
    if (id === 'openVerification' && !context.onOpenVerification) return t('collab:sequenceToolCommands.sequencingDisconnected');
    const panel = sequenceShortcuts.find(shortcut => shortcut.id === id && 'panel' in shortcut)?.panel;
    if (panel && (!context.onPanelsChange || !context.panelsShown?.some(group => group.some(item => item.id === panel)))) return t('collab:shortcuts.unavailable');
    if ((id === 'newFeature' && !context.onNewFeature) || (id === 'newPrimer' && !context.onNewPrimer) || (id === 'print' && !context.onPrint)
      || (id === 'find' && !context.onFind) || (['searchMaterials', 'compareMaterials', 'annotationList', 'editSequenceEnds', 'exportLocalSequence'].includes(id) && !context.onOpenTool)) return t('collab:shortcuts.unavailable');
    return false;
  };
  const run = (id: string) => {
    const context = getContext(), source = getSource(), owner = view.getDocumentViewState();
    if (!source || !owner) throw new Error(t('collab:sequenceToolCommands.synchronizing'));
    const geometry = { length: source.molecule.sequence.length, circular: !!source.molecule.circular }, selection = owner.read('selection');
    const select = (next: ViewSelection) => { context.onSelectionOrCaretChanged?.(next); owner.navigate(next, { edge: 'start' }); };
    if (id === 'select' || id === 'goTo') return openRange(id);
    if (id === 'find') return context.onFind?.();
    if (id === 'newFeature') return context.onNewFeature?.();
    if (id === 'newPrimer') return context.onNewPrimer?.();
    if (id === 'print') return context.onPrint?.();
    if (id === 'splitView') {
      const panel = splitCandidate(context);
      if (panel && context.panelsShown) return context.onPanelsChange?.(splitSequencePanel(context.panelsShown, panel.id));
      return;
    }
    if (id === 'openVerification') return context.onOpenVerification?.({ editorName: context.editorName, sequenceId: source.sequenceId });
    if (id === 'selectAll' || id === 'selectInverse') {
      if(id==='selectInverse'&&selection?.fragment){
        const inverse=inverseFragmentSelection({sequenceId:source.sequenceId,fragment:selection.fragment},source.molecule);
        if(inverse!==undefined)return select(inverse??{sequenceId:source.sequenceId,location:null,boundary:null});
        return;
      }
      const current = selectedSequenceSpan(selection, source).span;
      if (id === 'selectInverse' && current && rangeLength(current, geometry) === geometry.length)
        return select({ sequenceId: source.sequenceId, location: null, boundary: { position: current.start % geometry.length } });
      const position = selection?.boundary?.position ?? selection?.location?.parts[0]?.boundary?.position ?? 0;
      const span = id === 'selectInverse' && current ? fromOve(invertRange(toOve(current, geometry), geometry.length), geometry)
        : { start: geometry.circular && id === 'selectInverse' ? position : 0, end: geometry.circular && id === 'selectInverse' ? position + geometry.length : geometry.length };
      return select({ sequenceId: source.sequenceId, location: { operator: 'join', parts: [{ span, strand: 0 }] }, boundary: null });
    }
    if (id === 'reverseComplementSelection') {
      const span = selectedSequenceSpan(selection, source).span, record = view.getRecordEditorEdit();
      if (!span || !record) throw new Error(t('collab:sequenceToolCommands.selectContinuousRange'));
      const insert = applyCanonicalSequenceEdit(source.molecule, { add: [], update: [], remove: [], kind: 'extract', span, strand: -1 }).sequenceData;
      return record({ targetId: source.sequenceId, baseSequenceData: source.molecule,
        events: [{ add: [], update: [], remove: [], kind: 'splice', span, insert }] });
    }
    const shortcut = sequenceShortcuts.find(item => item.id === id && 'panel' in item);
    if (shortcut?.panel && context.panelsShown) {
      if (shortcut.toggleMapLayout) {
        const layout = context.panelsShown.flat().find(item => item.id === 'map')?.mapLayout ?? 'linear';
        owner.write('mapLayout', layout === 'linear' ? 'circular' : 'linear', 'user');
      }
      return context.onPanelsChange?.(activateSequencePanel(context.panelsShown, shortcut.panel));
    }
    return context.onOpenTool?.(id);
  };
  return Object.fromEntries(sequenceToolMenu().flatMap(group => group.submenu.map(item => [item.cmd, { isDisabled: () => unavailable(item.cmd), handler: () => run(item.cmd) }])));
}
