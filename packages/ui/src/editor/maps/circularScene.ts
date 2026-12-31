import { createElement, type ReactElement } from 'react';
import { getLanguage } from '@molbench/i18n';
import type { AnnotationVisibility, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { MapHighlight, SourceColorRun } from '@molbench/core/editor/types';
import { projectCircularMap, type ProjectionInput, type MapHit } from './circularProjection.ts';
import type { MapDisplay } from './mapAnalysis.ts';
import type { MapSelectionOverlay } from './CircularFragmentOverlay.tsx';
import { CircularScene, CircularSvg, type CircularSceneProps } from './circular/CircularScene.tsx';
import { layoutCircularMap, type CircularLayout, type CircularLayoutInput } from './circular/circularLayout.ts';
import './circular/style.css';
import './circular/Labels/style.css';

export interface MapCamera { readonly zoom?: number; readonly rotation?: number }
export interface DrawScene {
  readonly paint: ReactElement;
  readonly layout: CircularLayout;
  readonly hitIndex: ReadonlyMap<string, MapHit>;
  readonly cutsiteAt: ReturnType<typeof projectCircularMap>['cutsiteAt'];
}

export interface CircularMapInput extends ProjectionInput {
  readonly width: number;
  readonly height: number;
  readonly font: CircularLayoutInput['font'];
  readonly camera?: MapCamera;
  readonly selection?: ViewSelection | null;
  readonly hoveredId?: string | null;
  readonly compactLabelList?: CircularLayoutInput['compactLabelList'];
  readonly renderCompactList?: CircularSceneProps['renderCompactList'];
  readonly selectedIds?: Readonly<Record<string, unknown>>;
  readonly fitToContent?: boolean;
  readonly standalone?: boolean;
  readonly hideName?: boolean;
  readonly highlights?: readonly MapHighlight[];
  readonly sourceColors?: readonly SourceColorRun[];
  readonly selectionOverlays?: readonly MapSelectionOverlay[];
}

/** One projection cache per actual map; overlays never rebuild glyph data. */
export function createCircularScene() {
  let cached: ReturnType<typeof projectCircularMap> | undefined;
  let previousMolecule: ProjectionInput['molecule'] | undefined;
  let previousAnalysis: ProjectionInput['analysis'] | undefined;
  let previousCase: string | undefined;
  let previousLanguage: string | undefined;
  let previousPreferredEnzymes: readonly string[] | undefined;
  let previousRecorded: ProjectionInput['recordedCutsites'] | undefined;
  let previousSequenceId: ProjectionInput['sequenceId'] | undefined;
  let previousVisibility: MapDisplay['annotationVisibility'];
  let previousLabels: MapDisplay['annotationLabelVisibility'];
  let visibility: AnnotationVisibility = { axis: true, features: true, primers: true, parts: true };
  let labels: Readonly<Record<string, boolean>> = { features: true, primers: true, parts: true, cutsites: true };
  let previousSelectedIndex: ReadonlyMap<string, MapHit> | undefined;
  let previousSelectedKeys: readonly string[] = [];
  let selectedIds: Readonly<Record<string, boolean>> = {};
  let previousLayout: { input: CircularLayoutInput; result: CircularLayout } | undefined;
  let overlay: CircularSceneProps['overlay'] = { selectedIds };
  return (input: CircularMapInput): DrawScene => {
    const display = input.display ?? {};
    const { selection, width, height, fitToContent, hideName } = input;
    if (!cached || input.language !== previousLanguage || input.molecule !== previousMolecule || input.analysis !== previousAnalysis ||
      display.preferredEnzymes !== previousPreferredEnzymes || display.uppercaseSequenceMapFont !== previousCase || input.recordedCutsites !== previousRecorded || input.sequenceId !== previousSequenceId) {
      cached = projectCircularMap(input);
      previousLanguage = input.language;
      previousPreferredEnzymes = display.preferredEnzymes;
      previousMolecule = input.molecule; previousAnalysis = input.analysis; previousCase = display.uppercaseSequenceMapFont;
      previousRecorded = input.recordedCutsites; previousSequenceId = input.sequenceId;
    }
    const { hitIndex } = cached;
    if (display.annotationVisibility !== previousVisibility) {
      previousVisibility = display.annotationVisibility;
      visibility = { axis: true, features: true, primers: true, parts: true, ...display.annotationVisibility };
    }
    if (display.annotationLabelVisibility !== previousLabels) {
      previousLabels = display.annotationLabelVisibility;
      labels = { features: true, primers: true, parts: true, cutsites: true, ...display.annotationLabelVisibility };
    }
    const selectedKeys = Object.keys(input.selectedIds ?? {}).filter(key => input.selectedIds?.[key]);
    if (previousSelectedIndex !== hitIndex || selectedKeys.length !== previousSelectedKeys.length || selectedKeys.some(key => !previousSelectedKeys.includes(key))) {
      selectedIds = selectedKeys.length ? Object.fromEntries([...hitIndex].filter(([key]) => input.selectedIds?.[key]).map(([, hit]) => [hit.drawingId, true])) : {};
      previousSelectedKeys = selectedKeys; previousSelectedIndex = hitIndex;
    }
    const hoveredId = input.hoveredId ? hitIndex.get(input.hoveredId)?.drawingId ?? input.hoveredId : input.hoveredId;
    if (overlay?.hoveredId !== hoveredId || overlay.selectedIds !== selectedIds) overlay = { hoveredId, selectedIds };
    // Use the stable projection, viewport and typography only. A new control renderer,
    // selection or hover does not change the placement of any static glyph.
    const layoutInput: CircularLayoutInput = {
      sequenceData: cached.sequenceData, language: input.language ?? getLanguage(), font: input.font, width, height, fitToContent, hideName,
      zoomLevel: input.camera?.zoom ?? 1, rotationRadians: input.camera?.rotation ?? 0,
      annotationVisibility: visibility, annotationLabelVisibility: labels,
      compactLabelList: input.compactLabelList,
      overviewLabels: display.overviewLabels, labelSize: display.labelSize, labelLineIntensity: display.labelLineIntensity,
      showCicularViewInternalLabels: display.showCicularViewInternalLabels,
      sourceColors: input.sourceColors,
    };
    const previous = previousLayout;
    const layout = previous && (Object.keys(layoutInput) as (keyof CircularLayoutInput)[])
      .every(key => layoutInput[key] === previous.input[key]) ? previous.result : layoutCircularMap(layoutInput);
    previousLayout = { input: layoutInput, result: layout };
    if (input.standalone) {
      return { layout, paint: createElement(CircularSvg, { layout, standalone: true }), hitIndex, cutsiteAt: cached.cutsiteAt };
    }
    const paint = createElement(CircularScene, { layout, overlay, renderCompactList: input.renderCompactList,
      selection, sequenceId: input.sequenceId, circular: !!input.molecule.circular,
      highlights: input.highlights, selectionOverlays: input.selectionOverlays });
    return { layout, paint, hitIndex, cutsiteAt: cached.cutsiteAt };
  };
}
