import React from 'react';
import { useSequenceAnalysis } from '@molbench/ui/editor/SequenceAnalysisContext';
import { useTranslation } from '@molbench/i18n';
import { Badge, IconButton, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import { useDocumentViewport, useEditorChanges } from '@molbench/ui/components/WorkbenchViewContext';
import { displayedFeatureTypes, hiddenAnnotationEntries, hiddenFeatureTypes } from '../preferences/annotationVisibility.ts';

import FilterAltOutlined from '@mui/icons-material/FilterAltOutlined';
import { editorDisplayOptionsSx } from '@molbench/ui/editor/controls/EditorLayerControls';

/**
 * Type-level and individually hidden annotations of the displayed sequence.
 * Type masks are viewport settings; restoring an individual annotation edits content.
 */
export default function AnnotationVisibilityMenu({ disabled = false }: { disabled?: boolean; editorName?: string }) {
  const { t } = useTranslation('collab');
  const { setAnnotationsHidden } = useEditorChanges();
  const { getDocumentViewState } = useDocumentViewport();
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
  const label = t('annotationVisibility.label');
  const hiddenTypeCount = hiddenTypes.length > 0 ? t('annotationVisibility.hiddenTypeCount', { count: hiddenTypes.length }) : null;
  const toggleType = (type: string) => {
    owner.write('display', { annotationVisibility: { featureTypesToHide: { [type]: !hiddenTypes.includes(type) } } }, 'user');
  };
  const showAnnotation = (entry: typeof hiddenEntries[number]) => setAnnotationsHidden?.(source, [entry], false);
  const showAll = () => {
    owner.write('display', { annotationVisibility: { featureTypesToHide: Object.fromEntries(hiddenTypes.map(type => [type, false])) } }, 'user');
    if (hiddenEntries.length) setAnnotationsHidden?.(source, hiddenEntries, false);
    setAnchor(null);
  };
  return <>
    <Tooltip title={<>{label}{hiddenTypeCount && <><br />{hiddenTypeCount}</>}</>} placement="right"><span><IconButton size="small" aria-label={label}
      aria-describedby={hiddenTypes.length ? id + '-types' : undefined} aria-haspopup="menu" aria-expanded={!!anchor} aria-controls={anchor ? id + '-menu' : undefined} disabled={disabled}
      onClick={event => setAnchor(event.currentTarget)} sx={[editorDisplayOptionsSx, hiddenTypes.length > 0 && { color: 'primary.main' }]}>
      <Badge color="primary" badgeContent={hiddenTypes.length} sx={{ '& .MuiBadge-badge': { minWidth: 13, height: 13, px: .25, fontSize: 9, top: 2, right: 2 } }}>
        <FilterAltOutlined fontSize="small" />
      </Badge>
      {hiddenTypes.length > 0 && <span hidden id={id + '-types'}>{hiddenTypeCount}</span>}
    </IconButton></span></Tooltip>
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
