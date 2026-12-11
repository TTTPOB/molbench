import { CoreError } from '@molbench/core/document/shared';
import { t } from '@molbench/i18n';
import domtoimage from 'dom-to-image';

// Export the complete render with the existing DOM-to-image engine, not the viewport.
export async function sequenceExportPngBlob(element: HTMLElement | null | undefined, { renderer = domtoimage }: { renderer?: Pick<typeof domtoimage, 'toBlob'> } = {}) {
  if (!element) throw new CoreError('LOCAL_IMAGE_NOT_READY', t('collab:business.LOCAL_IMAGE_NOT_READY'));
  await document.fonts?.ready;
  // A resized scene stays mounted under a skeleton until its new layout commits.
  // Capture only that committed scene, never the temporary loading surface.
  await new Promise<void>((resolve, reject) => {
    const deadline = performance.now() + 2000;
    const ready = () => {
      if (!element.closest('[aria-busy="true"]') && !element.querySelector('[aria-busy="true"]')) { resolve(); return; }
      if (performance.now() >= deadline) { reject(new CoreError('LOCAL_IMAGE_NOT_READY', t('collab:business.LOCAL_IMAGE_NOT_READY'))); return; }
      requestAnimationFrame(ready);
    };
    requestAnimationFrame(ready);
  });
  const width = Math.ceil(Math.max(element.scrollWidth, element.getBoundingClientRect().width));
  const height = Math.ceil(Math.max(element.scrollHeight, element.getBoundingClientRect().height));
  if (!width || !height) throw new CoreError('LOCAL_IMAGE_SIZE_NOT_READY', t('collab:business.LOCAL_IMAGE_SIZE_NOT_READY'));
  if (width > 30000 || height > 30000) throw new CoreError('LOCAL_IMAGE_TOO_LARGE', t('collab:business.LOCAL_IMAGE_TOO_LARGE'));
  const blob = await renderer.toBlob(element, { width, height, bgcolor: '#ffffff', style: { overflow: 'visible', maxWidth: 'none', maxHeight: 'none' } });
  if (!(blob instanceof Blob)) throw new CoreError('INVALID_PNG_RESULT', t('collab:business.INVALID_PNG_RESULT'));
  return blob;
}
