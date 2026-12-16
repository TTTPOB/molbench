import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import SidebarResizer, { useMeasuredWidth } from './SidebarResizer.tsx';


type Props = Partial<Record<'navigation' | 'notices' | 'materials' | 'sequence' | 'secondary' | 'advanced' | 'designContext' | 'resultsContext' | 'referenceContext' | 'toolsContext', React.ReactNode>> & { contextNavigation?: { tabbed: boolean; header: React.ReactNode } | null; contextView?: string | null; documentKind?: string | null; contextOpen?: boolean };

// The shell presents documents; native views do not become additional documents.
export default function WorkbenchWorkspaceLayout({
  navigation, notices, materials, sequence, secondary, advanced,
  contextNavigation, designContext, resultsContext, referenceContext, toolsContext, contextView, documentKind = 'project', contextOpen = true,
}: Props) {
  const { t } = useTranslation('ui');
  const { ref, width } = useMeasuredWidth();
  const [contextWidth, setContextWidth] = useBrowserPreference('contextWidth');
  const minContextWidth = 280;
  const maxContextWidth = Math.max(minContextWidth, Math.min(960, width - 328));
  const visibleContextWidth = Math.round(Math.min(maxContextWidth, Math.max(minContextWidth, contextWidth)));
  const style: React.CSSProperties & { '--workbench-context-width': string } = { '--workbench-context-width': visibleContextWidth + 'px' };

  const hasContext = Boolean(contextNavigation || designContext || resultsContext || referenceContext || toolsContext);
  const panelProps = (view: string) => contextNavigation?.tabbed
    ? { role: 'tabpanel', 'aria-labelledby': 'workbench-context-tab-' + view }
    : { role: 'presentation' };
  return <div ref={ref} style={style} id="workbench-document-content" className={`workbench-workspace${sequence ? " has-sequence-view" : ""}`} data-document-kind={documentKind} data-context-view={contextView} data-context-open={hasContext && contextOpen}>

    {notices && <div className="workbench-workspace-notices">{notices}</div>}

    <div data-testid="workbench-main-area" className="workbench-main-area" style={{ isolation: 'isolate' }}>
      {navigation && <div className="workbench-project-heading">{navigation}</div>}
      {materials && <div className="workbench-materials-area">{materials}</div>}
      {sequence && <div className="workbench-sequence-area">{sequence}</div>}
      {secondary && <div className="workbench-secondary-area">{secondary}</div>}
      {advanced && <div className="workbench-advanced-area">{advanced}</div>}
    </div>
    {hasContext && contextOpen && <SidebarResizer side="right" controls="workbench-context-shell" label={t('common:resizeContext')} width={visibleContextWidth} min={minContextWidth} max={maxContextWidth} onResize={setContextWidth} />}
    {hasContext && <div id="workbench-context-shell" data-testid="workbench-context-shell" className="workbench-context-shell" style={{ position: 'relative', zIndex: 1 }} hidden={!contextOpen}>
      {contextNavigation && <div className="workbench-context-navigation" role={contextNavigation.tabbed ? 'navigation' : undefined} aria-label={contextNavigation.tabbed ? t('ui:cloning_design_view') : undefined}>{contextNavigation.header}</div>}
      <aside tabIndex={-1} id="workbench-context-design" className="workbench-context-view workbench-design-area" {...panelProps('design')} hidden={contextView !== 'design'}>{designContext}</aside>
      <aside id="workbench-context-results" className="workbench-context-view workbench-results-area" {...panelProps('results')} hidden={contextView !== 'results'}>{resultsContext}</aside>
      {toolsContext && <aside id="workbench-context-tools" className="workbench-context-view" {...panelProps('tools')} hidden={contextView !== 'tools'}>{toolsContext}</aside>}
      {referenceContext && <aside id="workbench-context-reference" className="workbench-context-view workbench-reference-area" {...panelProps('reference')} hidden={contextView !== 'reference'}>{contextOpen && contextView === 'reference' ? referenceContext : null}</aside>}
    </div>}
  </div>;
}
