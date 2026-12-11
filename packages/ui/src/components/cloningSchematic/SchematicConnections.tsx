import React from 'react';
import { straightenNearAlignedEdges } from '../cloningGraphLayout';

// View-only geometry from the actual map/caption boxes. It has its own state so a
// resize redraws wires without rebuilding molecular analysis or map annotations.
type Edge = Parameters<typeof straightenNearAlignedEdges<string>>[0][number];
interface SchematicConnectionsProps {
  figureRef: React.RefObject<HTMLElement>;
  productRef: React.RefObject<HTMLDivElement>;
  inputsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  inputKeys: readonly number[];
}
export default function SchematicConnections({ figureRef, productRef, inputsRef, inputKeys }: SchematicConnectionsProps) {
  const [drawing, setDrawing] = React.useState<{ width: number; height: number; paths: string[] } | null>(null);
  const marker = 'step-wire-' + React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  React.useEffect(() => {
    const figure = figureRef.current, product = productRef.current;
    if (!figure || !product || !inputKeys.length) { setDrawing(null); return undefined; }
    const measure = () => {
      const bounds = figure.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const box = (node: Element, id: string) => {
        const rect = node.getBoundingClientRect();
        return { id, x: rect.left - bounds.left, y: rect.top - bounds.top, width: rect.width, height: rect.height };
      };
      const ring = product.querySelector('.veAxisOuter');
      const target = box(ring || product, 'product');
      // Stop above the native ring's labels, not at its mostly empty SVG canvas.
      if (ring) target.y -= 20;
      const inputs = inputKeys.map(id => inputsRef.current.get(id)).filter(node => node !== undefined).map((node, index) => box(node, 'input-' + index));
      const nodes = new Map([...inputs, target].map(node => [node.id, node]));
      const edges = inputs.map((source, index) => {
        const x = source.x + source.width / 2, y = source.y + source.height;
        const targetX = target.x + target.width * (index + 1) / (inputs.length + 1);
        const busY = target.y - 12 - (inputs.length - index - 1) * 4;
        const blocked = inputs.some(other => other !== source && other.y > source.y + 1
          && x > other.x && x < other.x + other.width && other.y < busY);
        let points: Edge['points'];
        if (blocked) {
          const rowBottom = Math.max(...inputs.filter(other => Math.abs(other.y - source.y) < 1).map(other => other.y + other.height));
          const gutter = 8 + 24 * (index + 1) / (inputs.length + 1);
          points = [[x, y], [x, rowBottom + 8], [gutter, rowBottom + 8], [gutter, busY], [targetX, busY], [targetX, target.y]];
        } else points = x === targetX ? [[x, y], [x, target.y]] : [[x, y], [x, busY], [targetX, busY], [targetX, target.y]];
        return { from: source.id, to: target.id, points };
      });
      // Same spacing-based endpoint correction and obstruction rules as the graph.
      straightenNearAlignedEdges(edges, nodes);
      const next = { width: bounds.width, height: bounds.height,
        paths: edges.map(edge => edge.points.map(([x, y], index) => (index ? 'L ' : 'M ') + x + ' ' + y).join(' ')) };
      setDrawing(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    [figure, product, product.querySelector('.veAxisOuter'), ...inputKeys.map(id => inputsRef.current.get(id))].forEach(node => { if (node) observer.observe(node); });
    measure();
    return () => observer.disconnect();
  }, [figureRef, productRef, inputsRef, inputKeys]);
  if (!drawing) return null;
  return <svg className="cs-connections" aria-hidden="true" width={drawing.width} height={drawing.height} viewBox={'0 0 ' + drawing.width + ' ' + drawing.height}>
    <defs><marker id={marker} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 z" /></marker></defs>
    {drawing.paths.map((d, index) => <path key={index} d={d} markerEnd={'url(#' + marker + ')'} />)}
  </svg>;
}
