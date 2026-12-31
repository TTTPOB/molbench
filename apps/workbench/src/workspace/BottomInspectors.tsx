import React, { useRef } from 'react';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import { useTranslation } from '@molbench/i18n';
import { Button, Chip, Tooltip } from '@mui/material';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import History from '@mui/icons-material/History';
import DataObject from '@mui/icons-material/DataObject';

import type HistoryPanel from '../history/HistoryPanel';
type Props = { importFormats?: readonly string[]; history?: React.ReactNode; diagnostics?: React.ReactNode };

/** Both inspectors share one bottom-anchored surface and never change project state. */
export default function BottomInspectors({ history, diagnostics, importFormats }: Props) {
  const { t } = useTranslation('collab');
  const [active, setActive] = useBrowserPreference('bottomInspector');
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const historyPanel = React.useMemo(() => React.isValidElement<Pick<React.ComponentProps<typeof HistoryPanel>, 'compact' | 'onClose'>>(history) ? React.cloneElement(history, {
    compact: true, onClose: () => { setActive(null); triggers.current.history?.focus(); },
  }) : history, [history, setActive]);
  const allPanels: { id: NonNullable<typeof active>; content: React.ReactNode; label: string; Icon: typeof History }[] = [
    { id: 'history', content: history, label: t('bottomInspectors.history'), Icon: History },
    { id: 'diagnostics', content: diagnostics, label: t('bottomInspectors.moreInformation'), Icon: DataObject },
  ];
  const panels = allPanels.filter(panel => panel.content);
  return <div className="workbench-bottom-inspectors" onKeyDown={event => {
    if (event.key !== 'Escape' || !active) return;
    event.preventDefault();
    event.stopPropagation();
    triggers.current[active]?.focus();
    setActive(null);
  }}>
    {panels.map(({ id, content, label }) => <section key={id} hidden={active !== id} className={'workbench-bottom-panel workbench-' + id} id={'workbench-' + id + '-panel'} role="region" aria-labelledby={'workbench-' + id + '-toggle'}>{id === 'history' && React.isValidElement(content) ? historyPanel : <ToolPanel compact component="div" title={label} onClose={() => { setActive(null); triggers.current[id]?.focus(); }}>{active === id ? content : null}</ToolPanel>}</section>)}
    <footer data-testid="workbench-bottom-bar" className="workbench-bottom-bar">
    {panels.map(({ id, label, Icon }) => {
      const open = active === id;
      const Arrow = open ? ExpandMore : ExpandLess;
      return <div className={'workbench-' + id} key={id}>
        <Tooltip describeChild title={id === 'diagnostics' ? t('bottomInspectors.diagnosticsHint') : ''}>
          <Button variant="text" size="small" type="button" sx={{ gap: 0.5 }} id={'workbench-' + id + '-toggle'}
            ref={element => { triggers.current[id] = element; }} aria-expanded={open} aria-controls={'workbench-' + id + '-panel'}
            onClick={() => setActive(open ? null : id)}><Icon /><span>{label}</span><Arrow data-testid={'inspector-' + id + '-arrow'} data-direction={open ? 'down' : 'up'} /></Button>
        </Tooltip>
      </div>;
    })}
    {importFormats?.length ? <div className="workbench-import-formats">
      {importFormats.map(dialect => <Tooltip key={dialect} title={t('ui:genbankDialect.' + dialect + '.tooltip')}>
        <Chip size="small" variant="outlined" data-testid="files-import-format" label={t('ui:genbankDialect.' + dialect + '.label')} />
      </Tooltip>)}
    </div> : null}
    </footer>
  </div>;
}
