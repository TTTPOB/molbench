import React from 'react';
import { Box, IconButton, List, ListItemButton, Popover, TextField, Tooltip, Typography } from '@mui/material';
import Check from '@mui/icons-material/Check';
import ListAltOutlined from '@mui/icons-material/ListAltOutlined';
import useAutocomplete from '@mui/material/useAutocomplete';
import { t } from '@molbench/i18n';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import CompactName from '@molbench/ui/components/CompactName';
import DocumentTabStatus, { documentStatusLabels } from './DocumentTabStatus.tsx';
import type { TabEntry } from './tabPaths.ts';

type Props = {
  triggerRef?: React.Ref<HTMLButtonElement>;
  documents: readonly TabEntry[];
  activeDocument?: string | null;
  onSelect(key: string): unknown;
  disabled?: boolean;
};

function TabSearch({ documents, activeDocument, onSelect, onClose }: Omit<Props, 'disabled'> & { onClose(): void }) {
  const [statusKey, setStatusKey] = React.useState<string>();
  const { getRootProps, getInputProps, getInputLabelProps, getListboxProps, getOptionProps, groupedOptions } = useAutocomplete<TabEntry>({
    options: documents,
    open: true,
    autoHighlight: true,
    onHighlightChange: (_event, option, reason) => setStatusKey(reason === 'keyboard' ? option?.key : undefined),
    clearOnBlur: false,
    getOptionKey: document => document.key,
    getOptionLabel: document => document.name,
    filterOptions: (options, { inputValue }) => {
      const query = inputValue.trim().toLowerCase();
      return options.filter(document => document.name.toLowerCase().includes(query) || document.path?.toLowerCase().includes(query)
        || document.uploadSource?.toLowerCase().includes(query));
    },
    onClose: (_event, reason) => { if (reason === 'escape') onClose(); },
    onChange: (_event, document) => { if (document) onSelect(document.key); },
  });
  const { ref: inputRef, id: inputId, ...inputProps } = getInputProps();
  // The hook's result type also includes groups, but no groupBy is supplied.
  const matches = groupedOptions as TabEntry[];
  return <Box {...getRootProps()}>
    <Box sx={{ px: 1.5, pt: 1.5, pb: .5 }}>
      <TextField autoFocus fullWidth size="small" id={inputId} inputRef={inputRef}
        label={t('collab:documentTabs.search')} InputLabelProps={getInputLabelProps()} inputProps={inputProps} />
    </Box>
    {matches.length ? <List {...getListboxProps()} sx={{ position: 'relative', maxHeight: 'min(360px, 60vh)', overflowY: 'auto' }}>
      {matches.map((document, index) => {
        const { key, ...optionProps } = getOptionProps({ option: document, index });
        const current = document.key === activeDocument;
        return <ListItemButton component="li" key={key} {...optionProps} aria-current={current || undefined}
          sx={{ gap: .75, alignItems: 'flex-start', px: 1.5, py: .6, '&.Mui-focused': { bgcolor: 'action.hover' } }}>
          <Box component="span" sx={{ display: 'inline-flex', flex: 'none', color: 'text.secondary', mt: .2 }}>
            <EntityTypeIcon type={document.kind === 'project' ? 'project' : 'dna'} circular={document.circular} />
          </Box>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: .75 }}>
              <CompactName name={document.name} bold={current} title={document.name} />
              {(document.dirty || document.hasDraft || document.agentModified) && <Tooltip describeChild
                title={Object.values(documentStatusLabels(document)).filter(Boolean).join(' · ')}
                open={statusKey === document.key} onOpen={() => setStatusKey(document.key)} onClose={() => setStatusKey(undefined)}>
                <Box component="span" sx={{ display: 'flex', flexShrink: 0 }}><DocumentTabStatus document={document} /></Box>
              </Tooltip>}
            </Box>
            {document.uploadSource && <Box sx={{ color: 'text.secondary' }}>
              <CompactName name={t('collab:documentTabs.uploadSource', { name: document.uploadSource })} title={document.uploadSource} />
            </Box>}
            {document.path && <Typography component="div" variant="body2" color="text.secondary" noWrap dir="rtl" title={document.path} sx={{ textAlign: 'left' }}>
              <bdi dir="ltr">{document.shortPath ?? document.path}</bdi>
            </Typography>}
          </Box>
          {current && <Check fontSize="small" color="primary" />}
        </ListItemButton>;
      })}
    </List> : <Typography role="status" variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1.5 }}>
      {t('collab:documentTabs.noMatches')}
    </Typography>}
  </Box>;
}

export default function DocumentTabList({ triggerRef, documents, activeDocument, onSelect, disabled }: Props) {
  const [anchor, setAnchor] = React.useState<HTMLButtonElement | null>(null);
  const id = React.useId();
  const open = anchor !== null;
  const label = t('collab:documentTabs.allTabs');
  const close = () => setAnchor(null);
  return <>
    <Tooltip placement="right" disableInteractive title={open ? '' : label}>
      <Box component="span" sx={{ display: 'flex', flexShrink: 0, mx: .5 }}>
        {/* Keep the trigger focusable for Popover's focus restoration while selection is busy. */}
        <IconButton ref={triggerRef} size="small" aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : 0}
          sx={{ '&[aria-disabled=true]': { cursor: 'default', color: 'action.disabled' } }} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
          aria-controls={open ? id : undefined} onClick={event => { if (!disabled) setAnchor(event.currentTarget); }}>
          <ListAltOutlined fontSize="small" />
        </IconButton>
      </Box>
    </Tooltip>
    <Popover open={open} anchorEl={anchor} onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-modal': true, 'aria-label': label, id, sx: { width: 480, maxWidth: 'calc(100vw - 32px)' } } }}>
      {open && <TabSearch documents={documents} activeDocument={activeDocument} onClose={close} onSelect={key => { close(); onSelect(key); }} />}
    </Popover>
  </>;
}
