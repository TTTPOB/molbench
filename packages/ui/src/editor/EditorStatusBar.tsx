import React from 'react';
import { Box, Button, Tooltip, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { ViewportSelection } from '@molbench/protocol/session';
import SelectionInspector from './controls/SelectionInspector';
import type { SelectionInspectorProps } from './controls/SelectionInspector';
import { useSelectionActionsRecovery } from './row/SelectionToolbar';

export interface EditorStatusBarProps extends SelectionInspectorProps {
  context: CoordinateContext;
  selection: ViewportSelection | null;
  readOnly: boolean;
  onInverse: () => void;
  inverseDisabledReason?: string;
}

const StatusIdentity = React.memo(function StatusIdentity({ length, readOnly }: { length: number; readOnly: boolean }) {
  const { t } = useTranslation();
  return <>
    <Typography variant="caption">{t('ui:editorStatus.dna')}</Typography>
    <Typography variant="caption">{t(readOnly ? 'ove:readOnly' : 'ove:editable')}</Typography>
    <Typography variant="caption" data-test="veStatusBar-length">{t('ui:editorStatus.totalLength', { count: length })}</Typography>
  </>;
});
const SelectionRange = React.memo(function SelectionRange({ label }: { label: string }) {
  return <Typography variant="caption" data-test="veStatusBar-selection">{label}</Typography>;
});
const InverseSelection = React.memo(function InverseSelection({ disabled, reason, onClick }: { disabled: boolean; reason?: string; onClick: () => void }) {
  const { t } = useTranslation();
  return <Tooltip title={reason ?? ''}><span tabIndex={reason ? 0 : undefined}><Button size="small" data-shortcut="selectInverse" disabled={disabled} onClick={onClick}>{t('ove:selectInverse')}</Button></span></Tooltip>;
});

/** Controlled status presentation; the host owns selection and the existing thermodynamic query. */
export default function EditorStatusBar({ context, selection, readOnly, onInverse, inverseDisabledReason, ...inspector }: EditorStatusBarProps) {
  const { t } = useTranslation();
  const recover = useSelectionActionsRecovery();
  const inverse = React.useRef(onInverse); inverse.current = onInverse;
  const selectInverse = React.useCallback(() => inverse.current(), []);
  const span = selection?.location?.parts[0]?.span;
  const range = span ? toDisplay(span, context) : null;
  const label = range && 'start' in range ? t('ui:editorStatus.selection', { start: range.start, end: range.end })
    : selection?.boundary ? t('ui:editorStatus.caret', { position: selection.boundary.position }) : null;
  return <Box component="footer" data-testid="editor-status-bar" aria-label={t('ui:editorStatus.status')}
    sx={{ borderTop: 1, borderColor: 'divider', backgroundColor: 'action.hover', flexShrink: 0, minWidth: 0, px: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, minHeight: 33, fontVariantNumeric: 'tabular-nums' }}>
    {label && <SelectionRange label={selection?.fragment ? t('ove:duplexFragmentSelection', { range: label }) : label} />}
    <SelectionInspector {...inspector} />
    <StatusIdentity length={context.length} readOnly={readOnly} />
    {recover && span && <Button size="small" data-selection-recovery onClick={recover}>{t('ui:uxSelectionToolbar.recover')}</Button>}
    <InverseSelection disabled={!context.length || !!inverseDisabledReason} reason={inverseDisabledReason} onClick={selectInverse} />
  </Box>;
}
