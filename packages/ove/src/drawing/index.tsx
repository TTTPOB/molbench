import '../style.css';
import type { CSSProperties, ReactNode } from 'react';
import type { Molecule, Span } from '@molbench/protocol/schema';
import type { AnnotationVisibility } from '@molbench/core/editor/viewTypes';
import type { SourceColorRun } from '@molbench/core/editor/types';
import type { DrawProps } from '../CircularView/drawAnnotations';
import type SelectionLayer from '../CircularView/SelectionLayer';
import type { ComponentProps } from 'react';
import CircularScene from '../CircularView/index.tsx';
import { DrawingOverlayContext } from './OverlayContext.ts';
import type { DrawingOverlay } from './OverlayContext.ts';
export { mapPrimerAnnotations } from '../utils/mapPrimerAnnotations.ts';

export interface DrawingRange {
  readonly start: number;
  readonly end: number;
  readonly overlapsSelf?: boolean;
  readonly isWrappedAddon?: boolean;
  readonly cursorAtEnd?: boolean;
  readonly caretPosition?: number;
  readonly color?: string;
  readonly hideCarets?: boolean;
  readonly highlightSpan?: Readonly<Span>;
  readonly className?: string;
  readonly customTitle?: string;
  readonly style?: CSSProperties;
  readonly isSearchLayer?: boolean;
}

/** Private vendor drawing data: created only by the application's adapter. */
type AnnotationHandler = DrawProps['onClick'];
type CircularCallbacks = Partial<Record<`${string}Clicked` | `${string}DoubleClicked` | `${string}RightClicked`, AnnotationHandler>> & Partial<Record<`${string}Options`, Partial<DrawProps>>>;

export type DrawingAnnotationLayerName = `${Exclude<DrawProps['annotationType'], 'dnaSequences'>}s` | 'dnaSequences';

export interface CircularDrawScene extends CircularCallbacks {
  readonly sequenceData: { readonly sequence: string; readonly name?: Molecule['name']; readonly noSequence?: boolean; readonly size?: number; readonly isProtein?: boolean }
    & Partial<Record<DrawingAnnotationLayerName, DrawProps['annotations'] | null>>;
  readonly noRedux?: boolean;
  readonly readOnly?: boolean;
  readonly editorName?: string;
  readonly showAminoAcidUnitAsCodon?: boolean;
  readonly annotationHeight?: number;
  readonly spaceBetweenAnnotations?: number;
  readonly fullScreen?: boolean;
  readonly className?: string;
  readonly selectedAnnotations?: Readonly<Record<string, boolean>>;
  readonly searchLayerRightClicked?: ComponentProps<typeof SelectionLayer>['onRightClicked'];
  readonly selectionLayerRightClicked?: ComponentProps<typeof SelectionLayer>['onRightClicked'];
  readonly searchLayerClicked?: ComponentProps<typeof SelectionLayer>['onClick'];
  readonly width: number;
  readonly height: number;
  readonly zoomLevel: number;
  readonly rotationRadians: number;
  readonly overlay: DrawingOverlay;
  readonly renderAxisOverlay?: (radius: number) => ReactNode;
  readonly selectionLayer?: DrawingRange;
  readonly caretPosition?: number;
  readonly additionalSelectionLayers?: readonly DrawingRange[];
  readonly searchLayers?: readonly DrawingRange[];
  readonly annotationVisibility?: AnnotationVisibility;
  readonly annotationLabelVisibility?: Readonly<Record<string, boolean>>;
  /** Optional host-owned label list shown in a reserved strip when full-ring SVG labels shrink too far. */
  readonly compactLabelList?: {
    readonly height: number;
    readonly cameraArea: { readonly width: number; readonly height: number };
    readonly render: (ids: readonly string[]) => ReactNode;
  };
  readonly overviewLabels?: boolean;
  readonly labelSize?: number;
  readonly labelLineIntensity?: number;
  readonly showCicularViewInternalLabels?: boolean;
  readonly smartCircViewLabelRender?: boolean;
  readonly fontHeightMultiplier?: number;
  readonly hideName?: boolean;
  readonly fitToContent?: boolean;
  readonly nameFontSizeCircularView?: number;
  /** Canonical, non-wrapping source runs that recolour the backbone ring and DNA letters. */
  readonly sourceColors?: readonly SourceColorRun[];
}

/** Read-only paint; pointer gestures, menus and camera writes belong to the app. */
export function CircularDrawing({ scene }: { readonly scene: CircularDrawScene }) {
  return <DrawingOverlayContext.Provider value={scene.overlay}>
    <CircularScene {...scene} />
  </DrawingOverlayContext.Provider>;
}
