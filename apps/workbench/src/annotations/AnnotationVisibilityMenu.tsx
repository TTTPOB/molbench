import React from 'react';
import { useSequenceAnalysis } from '@molbench/ui/editor/SequenceAnalysisContext';
import { useTranslation } from '@molbench/i18n';
import { IconButton, ListItemText, Menu, MenuItem, SvgIcon, Tooltip, Typography } from '@mui/material';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import { displayedFeatureTypes, hiddenAnnotationEntries, hiddenFeatureTypes } from '../preferences/annotationVisibility.ts';

const FilterIcon = () => <SvgIcon sx={{ fontSize: 18 }}><path d="M4 5h16l-6 7v6l-4-2v-4z" /></SvgIcon>;

/**
 * Type-level and individually hidden annotations of the displayed sequence.
 * Type masks are viewport settings; restoring an individual annotation edits content.
 */
export default function AnnotationVisibilityMenu({ disabled = false }: { disabled?: boolean; editorName?: string }) {
  const { t } = useTranslation('collab');
  const { setAnnotationsHidden, getDocumentViewState } = useWorkbenchView();
  const frame = useSequenceAnalysis(), owner = getDocumentViewState();
  const visibility = frame.phase === 'ready' ? frame.display.annotationVisibility : null;
  const [anchor, setAnchor] = React.useState<HTMLButtonElement | null>(null);
  const id = React.useId();
  if (frame.phase !== 'ready' || !visibility || !owner) return null;
  const source = frame.source;
  const types = displayedFeatureTypes(source.molecule);
  const hiddenTypes = hiddenFeatureTypes(visibility);
  const hiddenEntries = hiddenAnnotationEntries(source.molecule);
  const allVisible = !hiddenTypes.length && !hiddenEntries.length;
  const toggleType = (type: string) => {
    owner.write('display', { annotationVisibility: { featureTypesToHide: { [type]: !hiddenTypes.includes(type) } } }, 'user');
  };
  const showAnnotation = (entry: typeof hiddenEntries[number]) => setAnnotationsHidden([entry.id], false);
  const showAll = () => {
    owner.write('display', { annotationVisibility: { featureTypesToHide: Object.fromEntries(hiddenTypes.map(type => [type, false])) } }, 'user');
    if (hiddenEntries.length) setAnnotationsHidden(hiddenEntries.map(entry => entry.id), false);
    setAnchor(null);
  };
  return <>
    <Tooltip title={t('annotationVisibility.label')} placement="right"><span><IconButton size="small" aria-label={t('annotationVisibility.label')}
      aria-describedby={hiddenTypes.length ? id + '-types' : undefined} aria-haspopup="menu" aria-expanded={!!anchor} aria-controls={anchor ? id + '-menu' : undefined} disabled={disabled}
      onClick={event => setAnchor(event.currentTarget)} sx={{ width: 24, height: 36, borderRadius: 1, color: hiddenTypes.length ? 'primary.main' : 'text.secondary' }}>
      <FilterIcon />
    </IconButton></span></Tooltip>
    {hiddenTypes.length > 0 && <Typography component="output" id={id + '-types'} aria-label={t('annotationVisibility.hiddenTypes')} sx={{ display: 'block', textAlign: 'center', fontSize: 11, lineHeight: 1.2, color: 'text.secondary' }}>{hiddenTypes.length}</Typography>}
    <Menu id={id + '-menu'} anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}>
      <MenuItem disabled={allVisible || (hiddenEntries.length > 0 && !setAnnotationsHidden)} onClick={showAll}>{t('annotationVisibility.showAll')}</MenuItem>
      <MenuItem divider disabled sx={{ opacity: 1 }}>{t('annotationVisibility.types')}</MenuItem>
      {types.map(({ type, count }) => {
        const hidden = hiddenTypes.includes(type);
        return <MenuItem key={type} role="menuitemcheckbox" aria-checked={!hidden} selected={!hidden} onClick={() => toggleType(type)} sx={{ justifyContent: 'space-between', gap: 2 }}>
          <ListItemText primary={type} /><Typography component="span" variant="caption" color="text.secondary">{count}</Typography>
        </MenuItem>;
      })}
      {!types.length && <MenuItem disabled>{t('annotationVisibility.noTypes')}</MenuItem>}
      {!!hiddenEntries.length && <MenuItem divider disabled sx={{ opacity: 1 }}>{t('annotationVisibility.hiddenAnnotations', { v1: hiddenEntries.length })}</MenuItem>}
      {hiddenEntries.map(entry => <MenuItem disabled={!setAnnotationsHidden} key={entry.collection + ':' + entry.id} aria-label={t('annotationVisibility.showAnnotation', { v1: entry.name || entry.type || entry.id })}
        onClick={() => showAnnotation(entry)}>
        <ListItemText primary={entry.name || entry.type || entry.id} secondary={entry.collectionLabel} />
      </MenuItem>)}
    </Menu>
  </>;
}
