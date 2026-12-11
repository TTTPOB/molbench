import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import SidebarResizer, { useMeasuredWidth } from './SidebarResizer.tsx';


type Props = Partial<Record<'navigation' | 'notices' | 'editorChrome' | 'materials' | 'sequence' | 'secondary' | 'advanced' | 'contextNavigation' | 'designContext' | 'resultsContext' | 'referenceContext' | 'toolsContext', React.ReactNode>> & { contextView?: string | null; documentKind?: string | null; contextOpen?: boolean };

// The shell presents documents; native views do not become additional documents.
export default function WorkbenchWorkspaceLayout({
  navigation, notices, editorChrome, materials, sequence, secondary, advanced,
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
  return <div ref={ref} style={style} id="workbench-document-content" className={`workbench-workspace${sequence ? " has-sequence-view" : ""}`} data-document-kind={documentKind} data-context-view={contextView} data-context-open={hasContext && contextOpen}>
    {navigation && <div className="workbench-primary-navigation">{navigation}</div>}
    {notices && <div className="workbench-workspace-notices">{notices}</div>}
    {editorChrome}
    <div data-testid="workbench-main-area" className="workbench-main-area" style={{ isolation: 'isolate' }}>
      {materials && <div className="workbench-materials-area">{materials}</div>}
      {sequence && <div className="workbench-sequence-area">{sequence}</div>}
      {secondary && <div className="workbench-secondary-area">{secondary}</div>}
      {advanced && <div className="workbench-advanced-area">{advanced}</div>}
    </div>
    {hasContext && contextOpen && <SidebarResizer side="right" controls="workbench-context-shell" label={t('common:resizeContext')} width={visibleContextWidth} min={minContextWidth} max={maxContextWidth} onResize={setContextWidth} />}
    {hasContext && <div id="workbench-context-shell" data-testid="workbench-context-shell" className="workbench-context-shell" style={{ position: 'relative', zIndex: 1 }} hidden={!contextOpen}>
      {contextNavigation && <nav className="workbench-context-navigation" aria-label={t('ui:cloning_design_view')}>{contextNavigation}</nav>}
      <aside id="workbench-context-design" className="workbench-context-view workbench-design-area" role="tabpanel" aria-labelledby="workbench-context-tab-design" hidden={contextView !== 'design'}>{designContext}</aside>
      <aside id="workbench-context-results" className="workbench-context-view workbench-results-area" role="tabpanel" aria-labelledby="workbench-context-tab-results" hidden={contextView !== 'results'}>{resultsContext}</aside>
      {toolsContext && <aside id="workbench-context-tools" className="workbench-context-view" role="tabpanel" aria-label={t('ui:current_dna_verification_tools')} hidden={contextView !== 'tools'}>{toolsContext}</aside>}
      {referenceContext && <aside id="workbench-context-reference" className="workbench-context-view workbench-reference-area" role="tabpanel" aria-labelledby="workbench-context-tab-reference" hidden={contextView !== 'reference'}>{contextOpen && contextView === 'reference' ? referenceContext : null}</aside>}
    </div>}
  </div>;
}
