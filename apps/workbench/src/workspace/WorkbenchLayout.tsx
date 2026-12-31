import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { GlobalStyles, IconButton, Tooltip, useTheme } from '@mui/material';
import FolderOpen from '@mui/icons-material/FolderOpen';
import FileSidebarContext from '../files/FileSidebarContext.ts';
import { SequenceFileCommandProvider } from '../editor/SequenceFileCommands';
import { ThemeProvider } from '@mui/system';
import { createWorkbenchTheme, workbenchGlobalStyles } from '@molbench/ui/theme/workbenchTheme';
import { useTranslation } from '@molbench/i18n';
import './workbench.css';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import BottomInspectors from './BottomInspectors';
import SidebarResizer, { useMeasuredWidth } from './SidebarResizer.tsx';

type Props = React.PropsWithChildren<{ busy?: boolean; filesPanel?: React.ReactElement<{ editorCommands?: React.ReactNode }>; documentTabs?: React.ReactElement<{ collapsed?: boolean }> } & Partial<Record<'projectReturn' | 'projectNavigation' | 'activity' | 'toolbar' | 'notice' | 'sidebar' | 'draftNotice' | 'currentDocument', React.ReactNode>> & React.ComponentProps<typeof BottomInspectors>>;
type CssVariables = React.CSSProperties & Record<`--${string}`, string | number>;

export const EditorCommandsHost = React.createContext<HTMLDivElement | null>(null);

// Layout only: authoritative state and transactions remain in WorkbenchContext/runtime.
export default function WorkbenchLayout({ busy, currentDocument, draftNotice, projectReturn, projectNavigation, filesPanel, activity, toolbar, notice, sidebar, documentTabs, children, history, diagnostics, importFormats }: Props) {
  const { t, i18n } = useTranslation('common');
  const language = i18n.resolvedLanguage;
  const [commands, setCommands] = React.useState<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    document.body.classList.add('workbench-page');
    return () => document.body.classList.remove('workbench-page');
  }, []);
  const [filesVisible, setFilesVisible] = useBrowserPreference('filesVisible');
  const collapseFiles = useCallback(() => setFilesVisible(false), [setFilesVisible]);
  const { ref: shellRef, width: shellWidth } = useMeasuredWidth();
  const [filesWidth, setFilesWidth] = useBrowserPreference('filesWidth');
  const minFilesWidth = Math.min(180, Math.floor(shellWidth * 0.45));
  const mainReserve = shellWidth > 900 ? 720 : 360;
  const maxFilesWidth = Math.max(minFilesWidth, Math.min(Math.floor(shellWidth / 2), shellWidth - mainReserve - 8));
  const visibleFilesWidth = Math.min(maxFilesWidth, Math.max(minFilesWidth, filesWidth));
  useLayoutEffect(() => {
    // OVE toasts are body portals; reserve the actual toolbar height.
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const measure = () => document.documentElement.style.setProperty('--workbench-toast-top', toolbar.getBoundingClientRect().height + 8 + 'px');
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    measure();
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--workbench-toast-top'); };
  }, []);
  const inspectors = useMemo(() => <BottomInspectors history={history} diagnostics={diagnostics} importFormats={importFormats} />, [history, diagnostics, importFormats]);
  const inheritedTheme = useTheme();
  // The public system provider retains this complete Material theme without re-cloning it on every render.
  const theme = useMemo(() => ({ ...createWorkbenchTheme(inheritedTheme, language), vars: null }), [inheritedTheme, language]);
  const spacingStyle: CssVariables = {
    "--workbench-space": theme.spacing(1),
    "--workbench-space-half": theme.spacing(0.5),
    "--workbench-control-inset": theme.spacing(1.25),
  };
  const resourcesStyle: CssVariables = { "--workbench-resources-width": visibleFilesWidth + "px" };
  return <ThemeProvider theme={theme}><GlobalStyles styles={workbenchGlobalStyles} /><SequenceFileCommandProvider><div className="cloning-workbench" style={spacingStyle}>
    <header ref={toolbarRef} className="workbench-toolbar" aria-label={t('toolbar')}>
      {filesPanel && React.cloneElement(filesPanel, {
        editorCommands: <>
          <div className="workbench-editor-commands" ref={setCommands} {...{ inert: busy ? '' : undefined }} />
          {projectNavigation && <div className="workbench-project-identity">{currentDocument}</div>}
          {projectNavigation}
          {!filesVisible && (projectNavigation || projectReturn) && <div className="workbench-document-identity">
            {projectReturn || currentDocument}
          </div>}
          <div className="workbench-activity">{activity}</div>
        </>,
      })}
      {toolbar}
    </header>
    {!filesVisible && draftNotice}
    {notice && <div className="workbench-notice">{notice}</div>}
    <div ref={shellRef} className="workbench-document-shell" data-resources-visible={filesVisible && !!sidebar} data-has-sidebar={!!sidebar} style={resourcesStyle}>
      {sidebar && <div className="workbench-left-column">
        {documentTabs && <div className="workbench-open-files">{React.cloneElement(documentTabs, { collapsed: !filesVisible })}</div>}
        <div className="workbench-project-navigation">
          {filesVisible && projectReturn}
          {filesVisible && draftNotice}
        </div>
        <FileSidebarContext.Provider value={collapseFiles}><div id="workbench-resources" data-testid="workbench-resources" className="workbench-resources" hidden={!filesVisible}>{sidebar}</div></FileSidebarContext.Provider>
        {!filesVisible && <div className="workbench-files-rail"><Tooltip title={t('expandResources')} placement="right"><IconButton aria-label={t('expandResources')} aria-expanded={false} aria-controls="workbench-resources" onClick={() => setFilesVisible(true)}><FolderOpen fontSize="small" /></IconButton></Tooltip></div>}
      </div>}
      {sidebar && filesVisible && <SidebarResizer side="left" controls="workbench-resources" label={t('resizeResources')} width={visibleFilesWidth} min={minFilesWidth} max={maxFilesWidth} onResize={setFilesWidth} />}
      <div className="workbench-document-main">
        <main className="workbench-content" aria-label={t('workspace')}><EditorCommandsHost.Provider value={commands}>{children}</EditorCommandsHost.Provider></main>
      </div>
    </div>
    {inspectors}
  </div></SequenceFileCommandProvider></ThemeProvider>;
}
