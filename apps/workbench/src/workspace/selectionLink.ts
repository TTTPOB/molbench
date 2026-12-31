import { deepLinkDigest, deepLinkMaterial } from '@molbench/core/document/deepLinks';
import { encodeDeepLink } from '@molbench/protocol/deepLinks';
import { toDisplay } from '@molbench/protocol/coordinates';
import { t } from '@molbench/i18n';
import { locateLibraryFile } from '../library/browserRoots.ts';
import type { SelectionActions } from '@molbench/ui/components/WorkbenchViewContext';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';

export async function prepareSelectionLink(owner: WorkbenchDocumentRuntime,
  { sequenceId, span, context, view }: Parameters<NonNullable<SelectionActions['prepareSelectionLink']>>[0]) {
  if (!owner.binding) return { reason: t(owner.unsavedContent ? 'collab:deepLinks.unsaved' : 'collab:deepLinks.uploaded') };
  const location = owner.binding.owner === 'cli' ? owner.binding.rootLocation
    : owner.handle ? await locateLibraryFile(owner.handle, { durable: true }) : null;
  if (!location || !owner.workspace.library.state.roots.some(root => root.rootId === location.rootId && !root.ephemeral)) {
    return { reason: t('collab:deepLinks.outsideFolders') };
  }
  if (!navigator.clipboard?.writeText) return { reason: t('collab:documentMenu.clipboardUnavailable') };
  const { project, draft } = owner.c.getState();
  const material = deepLinkMaterial(project, owner.nativeDocument, sequenceId);
  if (!material) return { reason: t('collab:deepLinks.material') };
  return { link: encodeDeepLink({
    rootId: location.rootId, path: location.relPath, material: owner.kind === 'project' ? material.id : undefined,
    view, target: { kind: 'range', range: toDisplay(span, context) }, digest: await deepLinkDigest(project, material, draft),
  }, window.location.origin) };
}
