import { bundleNodeEntry, importBundle } from '@molbench/utils/nodeBundle';
import type { RenderMapSvg } from './staticMapTypes.ts';

export type { StaticMapInput } from './staticMapTypes.ts';

type Renderer = { renderLinearMapSvg: RenderMapSvg; renderCircularMapSvg: RenderMapSvg };
let renderer: Promise<Renderer> | undefined;

/** Node entry. Only build the React painter on first use, never at session startup. */
function loadRenderer() {
  return renderer ??= bundleNodeEntry(new URL('./staticRenderers.ts', import.meta.url), {
    external: ['fontkit', 'subset-font', '@resvg/resvg-js', 'react', 'react-dom'], ignoreCss: true,
  }).then(output => importBundle<Renderer>(output));
}

export const renderLinearMapSvg: RenderMapSvg = async input => (await loadRenderer()).renderLinearMapSvg(input);
export const renderCircularMapSvg: RenderMapSvg = async input => (await loadRenderer()).renderCircularMapSvg(input);
