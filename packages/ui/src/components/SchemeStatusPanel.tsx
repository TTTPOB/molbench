import React from 'react';
import { useSelector, shallowEqual } from 'react-redux';
import { Button, IconButton, Menu, MenuItem, Tooltip } from '@mui/material';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import Close from '@mui/icons-material/Close';
import Check from '@mui/icons-material/Check';
import { useTranslation } from '@molbench/i18n';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { CloningProjectionState } from '../state/cloning';
import './SchemeStatusPanel.css';

export default function SchemeStatusPanel({ onClose, onLocate }: { onClose: () => void; onLocate: ((id: number) => void) | undefined }) {
  const { t } = useTranslation('collab');
  const { getScheme, getTargetName, getHasDraft, onDesignateTarget, onRecompute, getMaterialDisplayName } = useWorkbenchView();
  const scheme = getScheme(), targetName = getTargetName(), hasDraft = getHasDraft();
  useSelector((state: { cloning: CloningProjectionState }) => state.cloning, shallowEqual);
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  if (!scheme) return null;
  const { target, pending = [], recomputable = [], unfinished = [], unconnected = [], terminals = [] } = scheme;
  const resolved = target?.status === 'resolved';
  const alternatives = terminals.filter(id => id !== target?.sequenceId);
  // The workspace owns transient busy gating; only the shared draft gates this panel locally.
  const reason = hasDraft ? t('scheme.resolveDraft') : '';
  const nameOf = getMaterialDisplayName;
  const choose = (id: number | null) => { setAnchor(null); onDesignateTarget(id); };
  const menuButton = (label: React.ReactNode, primary = false) => <Tooltip title={reason} arrow><span>
    <Button size="small" variant={primary ? 'contained' : 'text'} disabled={!!reason || !onDesignateTarget}
      aria-haspopup="menu" aria-expanded={!!anchor} onClick={event => setAnchor(event.currentTarget)}
      endIcon={<ArrowDropDown />}>{label}</Button>
  </span></Tooltip>;
  const section = (key: string, ids: readonly number[], caption: string, tags = false) => ids.length > 0 && <section className="scheme-status-section" aria-label={t('scheme.' + key)}>
    <h3>{t('scheme.' + key)} <span className="scheme-status-count">{ids.length}</span></h3>
    <p>{t('scheme.' + caption)}</p>
    {key === 'needsRecompute' && !resolved && <p className="scheme-status-hint">{t('scheme.selectBeforeRecompute')}</p>}
    <ul>{ids.map(id => <li key={id}>
      <Button variant="text" size="small" disabled={!onLocate} onClick={() => onLocate?.(id)} aria-label={t('scheme.locateStep', { name: nameOf(id) })}>{nameOf(id)}</Button>
      {tags && pending.includes(id) && <span className="scheme-status-pending-tag">{t('scheme.needsRecompute')}</span>}
      {tags && !pending.includes(id) && scheme.kept?.includes(id) && <span className="scheme-status-kept-tag">{t('scheme.keptTag')}</span>}
    </li>)}</ul>
  </section>;
  return <aside className="scheme-status-panel" aria-label={t('scheme.status')}>
    <header><h2>{t('scheme.status')}</h2><IconButton size="small" aria-label={t('scheme.closeStatus')} onClick={onClose}><Close fontSize="small" /></IconButton></header>
    <div className="scheme-status-product">
      <h3>{t('scheme.finalProduct')}
        {resolved && <Button size="small" variant="text" disabled={!onLocate} onClick={() => onLocate?.(target.sequenceId)}>{t('scheme.locateProduct')}</Button>}
      </h3>
      {resolved ? ((alternatives.length > 0 || target.explicit)
        ? menuButton(targetName || nameOf(target.sequenceId))
        : <p className="scheme-status-product-name">{targetName || nameOf(target.sequenceId)}</p>)
        : <><p>{t(target?.status === 'ambiguous' ? 'scheme.productUnselected' : 'scheme.noCompletedProduct')}</p>
          {target?.status === 'ambiguous' && menuButton(t('scheme.chooseProduct'), true)}</>}
    </div>
    {resolved && recomputable.length > 0 && <Tooltip title={reason} arrow><span className="scheme-status-recompute">
      <Button variant="contained" size="small" fullWidth disabled={!!reason || !onRecompute} onClick={onRecompute}>{t('scheme.previewRecompute', { count: recomputable.length })}</Button>
    </span></Tooltip>}
    {resolved && recomputable.length === 0 && <p className="scheme-status-current"><Check fontSize="small" />{t(scheme.complete ? 'scheme.schemeCurrent' : 'scheme.productCurrent')}</p>}
    {section('needsRecompute', resolved ? recomputable : pending, 'staleCaption')}
    {section('outsideProductChain', unconnected, 'outsideCaption', true)}
    {section('unfinished', unfinished, 'unfinishedCaption')}
    <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
      {alternatives.map(id => <MenuItem key={id} disabled={!!reason} onClick={() => choose(id)}>{nameOf(id)}</MenuItem>)}
      {resolved && target.explicit && <MenuItem disabled={!!reason} onClick={() => choose(null)}>{t('scheme.cancelDesignation')}</MenuItem>}
    </Menu>
  </aside>;
}
