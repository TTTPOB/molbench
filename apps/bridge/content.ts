import { contentValue, omittedContent } from '@molbench/protocol/content';
import type { DocumentSession } from './session.ts';

export function workspaceContent(session: DocumentSession, content?: unknown) {
  const state = session.summary(), { workspace } = state;
  if (contentValue(content, ['meta', 'full'], 'meta') === 'full') {
    const openedDocuments = workspace.openedDocuments.map(document => {
      if (document.kind !== 'project') return document;
      const { project, descriptionDraft } = session.requireRecord(document.documentKey).c.getState();
      const projectDetails = { name: project.name ?? null, description: project.strategy.description ?? '', scheme: session.runtime.describeScheme(project) };
      return { ...document, projectDetails, hasDescriptionDraft: descriptionDraft != null };
    });
    return { ...state, workspace: { ...workspace, openedDocuments } };
  }
  const result = {
    mode: state.mode, activeDocument: state.activeDocument, selections: state.selections,
    documents: workspace.openedDocuments.map(({ documentKey, kind, name, dirty, hasDraft, selections }) => ({ documentKey, kind, name: name ?? null, dirty, hasDraft, selections })),
    views: state.views.map(({ viewKey, documentKey, kind, name, sequenceId }) => ({ viewKey, documentKey, kind, name: name ?? null, ...(sequenceId === undefined ? {} : { sequenceId }) })),
    sequences: workspace.sequences.map(({ id, name, length, topology, superseded }) => ({ id, name, length, topology, superseded })),
    primers: workspace.primers.map(({ id, name, length }) => ({ id, name, length })),
    ...(state.scheme === undefined ? {} : { scheme: state.scheme }),
  };
  const fetch = { operation: 'inspectWorkspace', params: { content: 'full' } };
  const omitted = Object.entries(state).flatMap(([key, value]) => key in result || value === undefined ? [] : [omittedContent(key, value, fetch)]);
  // Views are projected too; one entry identifies each omitted metadata field.
  state.views.forEach((view, index) => {
    for (const [key, value] of Object.entries(view)) if (!(key in result.views[index]) && value !== undefined) omitted.push(omittedContent('views[' + index + '].' + key, value, fetch));
  });
  return { ...result, ...(omitted.length ? { omitted } : {}) };
}
