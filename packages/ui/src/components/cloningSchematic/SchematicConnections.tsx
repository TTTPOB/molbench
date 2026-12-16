import React from 'react';
import type { CloningSchematicModel } from './cloningSchematicModel';

interface SchematicConnectionsProps {
  figureRef: React.RefObject<HTMLElement>;
  productRef: React.RefObject<HTMLDivElement>;
  rows: readonly CloningSchematicModel['inputs'][];
}
export default function SchematicConnections({ figureRef, productRef, rows }: SchematicConnectionsProps) {
  const [drawing, setDrawing] = React.useState<{ width: number; height: number; paths: string[]; arrow: string } | null>(null);
  const marker = 'step-wire-' + React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  React.useEffect(() => {
    const figure = figureRef.current, product = productRef.current;
    if (!figure || !product || !rows.length) { setDrawing(null); return undefined; }
    const branches = [...figure.querySelectorAll('.cs-branch-row')].map(row => [...row.children]);
    const measure = () => {
      const bounds = figure.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      // Join each row below its lowest caption. Earlier rows share a spine in
      // the left gutter; only the product name receives an arrow, never a range.
      const paths: string[] = [];
      const center = bounds.width / 2;
      const spine = 12;
      let firstBus = 0, lastBus = 0;
      branches.forEach((row, index) => {
        const boxes = row.map(child => child.getBoundingClientRect());
        const bus = Math.max(...boxes.map(rect => rect.bottom)) - bounds.top + 10;
        if (!index) firstBus = bus;
        lastBus = bus;
        const xs = boxes.map(rect => {
          const x = rect.left - bounds.left + rect.width / 2;
          paths.push(`M ${x} ${rect.bottom - bounds.top} V ${bus}`);
          return x;
        });
        if (rows.length > 1) xs.push(spine);
        if (index === rows.length - 1) xs.push(center);
        paths.push(`M ${Math.min(...xs)} ${bus} H ${Math.max(...xs)}`);
      });
      if (rows.length > 1) paths.push(`M ${spine} ${firstBus} V ${lastBus}`);
      const arrow = `M ${center} ${lastBus} V ${product.getBoundingClientRect().top - bounds.top - 2}`;
      const next = { width: bounds.width, height: bounds.height, paths, arrow };
      setDrawing(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    [figure, product, ...branches.flat()].forEach(node => observer.observe(node));
    measure();
    return () => observer.disconnect();
  }, [figureRef, productRef, rows]);
  if (!drawing) return null;
  return <svg className="cs-connections" aria-hidden="true" width={drawing.width} height={drawing.height} viewBox={'0 0 ' + drawing.width + ' ' + drawing.height}>
    <defs><marker id={marker} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 z" /></marker></defs>
    {drawing.paths.map((d, index) => <path key={index} d={d} />)}
    <path d={drawing.arrow} markerEnd={'url(#' + marker + ')'} />
  </svg>;
}
