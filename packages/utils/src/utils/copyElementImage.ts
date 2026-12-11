import { t } from '@molbench/i18n';

/** The existing html2canvas path, scoped to its caller and acknowledged by the actual OS write. */
export async function copyElementImage(element: HTMLElement): Promise<void> {
  const failure = () => new Error(t('ove:errorCopyingTheImageTryJustTakingAScreenshotInstead'));
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw failure();
  const image = import('html2canvas').then(module => module.default(element, { logging: false })).then(canvas => new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(failure()), 'image/png');
  }));
  // Pass the pending image before awaiting capture so transient clipboard permission remains usable.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
}
