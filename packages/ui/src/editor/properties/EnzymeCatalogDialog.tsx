import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, MenuItem, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import EnzymeViewer from "../../components/form/EnzymeViewer";
import { useTranslation } from '@molbench/i18n';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import WorkbenchDialog from '../../components/dialogs/WorkbenchDialog';
import LoadingState from '../../components/LoadingState';

// False means the owning decision was cancelled; thrown business errors remain visible.
type GroupResult = void | boolean | Promise<void | boolean>;
export interface EnzymeCatalogDialogProps {
  open: boolean; onClose: () => void; catalog: CatalogModel;
  phase: 'loading' | 'ready' | 'error'; error?: string; retry: () => void;
  groups: Record<string, readonly string[]>; countsByName: Record<string, number>;
  currentNames: readonly string[]; onInfo: (name: string) => void;
  onCopyRecognition: (sequence: string) => void | Promise<void>;
  onCreateGroup: (name: string, names: readonly string[]) => GroupResult;
  onRenameGroup: (name: string, nextName: string) => GroupResult;
  // The owning shell uses the shared application decision dialog before destructive changes.
  onDeleteGroup: (name: string) => GroupResult;
  onRemoveMembers: (name: string, names: readonly string[]) => GroupResult;
  onUpdateGroup: (name: string, names: readonly string[]) => GroupResult;
}

interface CatalogListProps {
  enzymes: CatalogModel['entries'];
  countsByName: Record<string, number>;
  selected: readonly string[];
  pending: boolean;
  onSelectionChange: (names: readonly string[]) => void;
  onPreview: (name: string) => void;
  onInfo: (name: string) => void;
}

function CatalogList({ enzymes, countsByName, selected, pending, onSelectionChange, onPreview, onInfo }: CatalogListProps) {
  const { t } = useTranslation('ove');
  const scroll = React.useRef<HTMLDivElement>(null);
  const [focused, setFocused] = React.useState<string | null>(null);
  const focusedIndex = enzymes.findIndex(enzyme => enzyme.name.toLowerCase() === focused);
  const virtual = useVirtualizer({
    count: enzymes.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 42,
    getItemKey: index => enzymes[index].name.toLowerCase(),
    overscan: 2,
    rangeExtractor: range => {
      const indices = new Set(defaultRangeExtractor(range));
      // Preserve native Tab entry points and the focused row's immediate Tab/Shift+Tab neighbors.
      if (enzymes.length) { indices.add(0); indices.add(enzymes.length - 1); }
      if (focusedIndex >= 0) for (let index = Math.max(0, focusedIndex - 1); index <= Math.min(enzymes.length - 1, focusedIndex + 1); index++) indices.add(index);
      return [...indices].sort((a, b) => a - b);
    },
  });
  return <Box ref={scroll} role="group" aria-label={t('catalogEnzymes')} sx={{ maxHeight: 'min(45vh, 360px)', overflowY: 'auto', minHeight: 0, border: 1, borderColor: 'divider', borderRadius: 1 }}>
    <Box sx={{ height: virtual.getTotalSize(), width: '100%', position: 'relative' }}>
      {virtual.getVirtualItems().map(item => {
        const enzyme = enzymes[item.index], name = enzyme.name.toLowerCase();
        return <Box key={item.key} data-index={item.index} ref={virtual.measureElement}
          onMouseEnter={() => onPreview(name)} onFocusCapture={() => { setFocused(name); onPreview(name); }}
          sx={{ position: 'absolute', top: 0, left: 0, width: '100%', boxSizing: 'border-box', transform: 'translateY(' + item.start + 'px)', display: 'flex', alignItems: 'center', px: 1, gap: 1 }}>
          <FormControlLabel sx={{ flex: 1, minWidth: 0, mr: 0 }} label={enzyme.name + ' (' + (countsByName[name] ?? 0) + ')'} control={<Checkbox checked={selected.includes(name)} disabled={pending} onChange={event => onSelectionChange(event.target.checked ? [...selected, name] : selected.filter(value => value !== name))} />} />
          <Tooltip title={t('enzymeDisplay.detailsFor', { name: enzyme.name })}><IconButton aria-label={t('enzymeDisplay.detailsFor', { name: enzyme.name })} onClick={() => onInfo(name)}><InfoOutlined /></IconButton></Tooltip>
        </Box>;
      })}
    </Box>
    {!enzymes.length && <p role="status">{t('copyEnzymesFromOtherGroupsToYourCustomGroup')}</p>}
  </Box>;
}

export default function EnzymeCatalogDialog(props: EnzymeCatalogDialogProps) {
  const { open, onClose, catalog, phase, error, retry, groups, countsByName, currentNames, onInfo } = props;
  const { t } = useTranslation('ove');
  const [query, setQuery] = React.useState('');
  const [group, setGroup] = React.useState<string | null>(null);
  const [draftName, setDraftName] = React.useState('');
  const [target, setTarget] = React.useState('');
  const [selections, setSelections] = React.useState<Record<string, readonly string[]>>({});
  const [pending, setPending] = React.useState(false);
  const [groupError, setGroupError] = React.useState('');
  const [hovered, setHovered] = React.useState('');
  const preview = catalog.byName[hovered];
  const activeGroup = group != null && groups[group] ? group : null;
  const key = activeGroup ?? '';
  const selected = selections[key] ?? [];
  const members = activeGroup == null ? catalog.entries : (groups[activeGroup] ?? []).flatMap(name => catalog.byName[name.toLowerCase()] ?? []);
  const filtered = members.filter(enzyme => (enzyme.name + ' (' + (countsByName[enzyme.name.toLowerCase()] ?? 0) + ') ' + enzyme.site).toLowerCase().includes(query.toLowerCase()));
  const changeSelection = (names: readonly string[]) => setSelections(previous => ({ ...previous, [key]: names }));
  const apply = async (operation: () => GroupResult, success?: () => void) => {
    setPending(true); setGroupError('');
    try { if (await operation() !== false) success?.(); }
    catch (caught) { setGroupError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setPending(false); }
  };
  const create = (names: readonly string[]) => void apply(() => props.onCreateGroup(draftName, names), () => { setGroup(draftName.trim()); setDraftName(''); });
  return <WorkbenchDialog open={open} onClose={onClose} title={t('manageEnzymes')} maxWidth="md" leadingAction={undefined} contentSx={undefined} actions={<Button onClick={onClose}>{t('ui:close')}</Button>}>
    {phase === 'loading' ? <LoadingState label={t('loadingEnzymes')} /> : phase === 'error' ? <LoadingState error={error || t('catalogUnavailable')} onRetry={retry} /> : <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(160px, 1fr) minmax(0, 3fr)' }, gap: 2, minHeight: 0 }}>
      <Box sx={{ display: 'grid', alignContent: 'start', gap: 1, minWidth: 0 }}>
        <TextField select size="small" label={t('enzymeGroups')} value={activeGroup ?? ''} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} disabled={pending} onChange={event => setGroup(event.target.value || null)}><MenuItem value="">{t('catalogEnzymes')}</MenuItem>{Object.keys(groups).map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}</TextField>
        <TextField size="small" label={t('enzymeDisplay.newGroupName')} value={draftName} disabled={pending} onChange={event => setDraftName(event.target.value)} />
        <Button disabled={pending || !draftName.trim()} onClick={() => create([])}>{t('createNewGroup')}</Button>
        <Button variant="contained" disabled={pending || !draftName.trim()} onClick={() => create(currentNames)}>{t('enzymeDisplay.saveCurrentGroup')}</Button>
        <Button disabled={pending || activeGroup == null || !draftName.trim()} onClick={() => { if (activeGroup != null) void apply(() => props.onRenameGroup(activeGroup, draftName), () => { setGroup(draftName.trim()); setDraftName(''); }); }}>{t('editGroupName')}</Button>
        <Button color="error" disabled={pending || activeGroup == null} onClick={() => { if (activeGroup != null) void apply(() => props.onDeleteGroup(activeGroup), () => setGroup(null)); }}>{t('deleteGroup')}</Button>
      </Box>
      <Box sx={{ display: 'grid', alignContent: 'start', gap: 1, minWidth: 0 }}>
        <TextField size="small" label={t('searchByNameOrOfCuts')} value={query} onChange={event => setQuery(event.target.value)} />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}><Button disabled={pending || !filtered.length} onClick={() => changeSelection([...new Set([...selected, ...filtered.map(enzyme => enzyme.name.toLowerCase())])])}>{t('commands.selectAll')}</Button><Button disabled={pending || !selected.length} onClick={() => changeSelection([])}>{t('deselectCount', { count: selected.length })}</Button></Box>
        <CatalogList enzymes={filtered} countsByName={countsByName} selected={selected} pending={pending} onSelectionChange={changeSelection} onPreview={setHovered} onInfo={onInfo} />
        <Box sx={{ height: 120, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto', gap: 1, minWidth: 0 }}>
          <Box sx={{ overflow: 'auto', minHeight: 0 }}>{preview && <EnzymeViewer enzyme={preview} />}</Box>
          <Button sx={{ justifySelf: 'start' }} disabled={pending || !preview} onClick={() => { if (preview) void apply(() => props.onCopyRecognition(preview.site)); }}>{t('copyRecognitionSite')}</Button>
        </Box>
        <TextField select size="small" label={t('copyEnzymeCount', { count: selected.length })} value={groups[target] && target !== activeGroup ? target : ''} onChange={event => setTarget(event.target.value)} disabled={pending}><MenuItem value="">{t('enzymeDisplay.chooseGroup')}</MenuItem>{Object.keys(groups).filter(name => name !== activeGroup).map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}</TextField>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button disabled={pending || !selected.length || !groups[target] || target === activeGroup} onClick={() => void apply(() => props.onUpdateGroup(target, [...groups[target], ...selected]), () => changeSelection([]))}>{t('copySelectionToAnotherGroup')}</Button>
          <Button color="error" disabled={pending || !selected.length || activeGroup == null} onClick={() => { if (activeGroup != null) void apply(() => props.onRemoveMembers(activeGroup, selected), () => changeSelection([])); }}>{t('removeEnzymes')}</Button>
        </Box>
      </Box>
      {groupError && <Alert severity="error" sx={{ gridColumn: '1 / -1' }}>{groupError}</Alert>}
    </Box>}
  </WorkbenchDialog>;
}
