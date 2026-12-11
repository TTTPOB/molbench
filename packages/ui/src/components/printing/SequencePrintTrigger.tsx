import React from 'react';
import { t } from '@molbench/i18n';
import './SequencePrintTrigger.css';

interface SequencePrintTriggerProps {
  trigger: () => React.ReactElement<Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>>;
  content: () => HTMLElement | null;
  copyStyles?: boolean;
  ignoreLinks?: boolean;
  pageStyle?: string;
  bodyClass?: string;
  onBeforePrint?: () => void;
  onAfterPrint?: () => void;
}

/** Clone the owned preview into an isolated print document, including CSSOM styles. */
export default class SequencePrintTrigger extends React.Component<SequencePrintTriggerProps> {
  private linkTotal = 0;
  private linkLoaded = 0;

  private triggerPrint(target: HTMLIFrameElement) {
    const { onBeforePrint, onAfterPrint } = this.props;
    onBeforePrint?.();
    setTimeout(() => {
      const printWindow = target.contentWindow;
      if (!printWindow) throw new Error(t('ui:printPreview.unavailable'));
      printWindow.focus();
      printWindow.print();
      setTimeout(() => target.remove(), 500);
      onAfterPrint?.();
    }, 500);
  }

  private startPrint = () => {
    const { bodyClass = '', content, copyStyles = true, ignoreLinks = false, pageStyle } = this.props;
    const contentNodes = content();
    if (!contentNodes) throw new Error(t('ui:printPreview.unavailable'));
    const printWindow = document.createElement('iframe');
    printWindow.setAttribute('data-testid', 'sequence-print-frame');
    const linkNodes = document.querySelectorAll('link[rel="stylesheet"]');
    this.linkTotal = linkNodes.length;
    this.linkLoaded = 0;
    const markLoaded = () => {
      this.linkLoaded++;
      // Ignoring link readiness already schedules the print below, not a second print on load.
      if (!ignoreLinks && this.linkLoaded === this.linkTotal) this.triggerPrint(printWindow);
    };

    printWindow.onload = () => {
      const domDoc = printWindow.contentDocument;
      if (!domDoc) throw new Error(t('ui:printPreview.unavailable'));
      const srcCanvasEls = contentNodes.querySelectorAll('canvas');
      domDoc.open();
      domDoc.write(contentNodes.outerHTML);
      domDoc.close();
      printWindow.style.position = 'absolute';
      printWindow.style.top = '-1000px';
      printWindow.style.left = '-1000px';
      printWindow.style.width = domDoc.body.scrollWidth + 'px';
      printWindow.style.height = domDoc.body.scrollHeight + 'px';

      const styleEl = domDoc.createElement('style');
      styleEl.appendChild(domDoc.createTextNode(pageStyle ?? '@page { size: auto; margin: 0mm; } @media print { body { -webkit-print-color-adjust: exact; } }'));
      domDoc.head.appendChild(styleEl);
      if (bodyClass.length) domDoc.body.classList.add(bodyClass);

      try {
        domDoc.querySelectorAll('canvas').forEach((node, index) => {
          const context = node.getContext('2d'), source = srcCanvasEls[index];
          if (context && source) context.drawImage(source, 0, 0);
        });
      } catch (error) {
        console.warn('An error occurred copying canvas elements for printing:', error);
      }

      if (copyStyles) {
        document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node, index) => {
          if (node instanceof HTMLStyleElement) {
            const style = domDoc.createElement('style');
            if (node.sheet) {
              const css = Array.from(node.sheet.cssRules, rule => rule.cssText).join('\r\n');
              style.setAttribute('id', 'react-to-print-' + index);
              style.appendChild(domDoc.createTextNode(css));
            }
            domDoc.head.appendChild(style);
          } else if (node instanceof HTMLLinkElement) {
            const link = domDoc.createElement('link');
            for (const attribute of node.attributes) link.setAttribute(attribute.name, attribute.value);
            link.onload = markLoaded;
            link.onerror = markLoaded;
            domDoc.head.appendChild(link);
          }
        });
      }
      if (this.linkTotal === 0 || !copyStyles || ignoreLinks) this.triggerPrint(printWindow);
    };
    document.body.appendChild(printWindow);
  };

  override render() {
    return React.cloneElement(this.props.trigger(), { onClick: this.startPrint });
  }
}
