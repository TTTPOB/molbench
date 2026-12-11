import { createContext } from 'react';
import type { ComponentType } from 'react';
import type { Annotation, Molecule, Primer } from '@molbench/protocol/schema';
import type { PrimerPaints } from '@molbench/core/editor/types';
import type { DisplaySettings } from '@molbench/core/editor/viewTypes';

export interface PhysicalPrimerPanelRow {
  key: string;
  name: string;
  full5to3Sequence: string;
  reason?: string;
  annotationIds: NonNullable<Annotation['id']>[];
  visible: boolean;
  notes: NonNullable<Annotation['notes']>;
  linked?: boolean;
  partiallyHidden?: boolean;
}

/** View-only host slot; grouping and document mutations remain with the workbench. */
export interface PhysicalPrimersPanelProps {
  physicalPrimerVisibility: {
    rows: readonly PhysicalPrimerPanelRow[];
    setVisible?: (keys: readonly string[], visible: boolean) => unknown;
  };
  dnaName?: string | null;
  dimensions?: { height?: number };
  tabHeight?: number;
  onDeleteAnnotations?: (request: { annotationIds: NonNullable<Annotation['id']>[] }) => unknown;
  editorName?: string;
  readOnly?: boolean;
}

/** Paint facts and the optional workbench-owned panel share one material-scoped publication. */
export type PrimerDisplayValue = Readonly<Record<string, unknown>> & {
  readonly template?: Partial<Molecule> | null;
  readonly projections: PrimerPaints;
  readonly minBasesPerRow?: DisplaySettings["minBasesPerRow"];
  readonly maxBasesPerRow?: DisplaySettings["maxBasesPerRow"];
  readonly rowFontSize?: number;
  readonly minimumDisplayedTm?: number;
  readonly clearQuery?: () => void;
  readonly query?: {
    readonly name?: Primer['name'];
    readonly count: number;
    readonly hiddenCount: number;
    readonly failures: number;
  };
  readonly physicalPrimerDocumentKey?: string;
  readonly documentName?: string | null;
  readonly onDeleteAnnotations?: PhysicalPrimersPanelProps['onDeleteAnnotations'];
} & ({
  readonly physicalPrimersPanel?: undefined;
  readonly physicalPrimerVisibility?: PhysicalPrimersPanelProps['physicalPrimerVisibility'];
} | {
  readonly physicalPrimersPanel: ComponentType<PhysicalPrimersPanelProps>;
  readonly physicalPrimerVisibility: PhysicalPrimersPanelProps['physicalPrimerVisibility'];
});

/** Equivalent template snapshots share coordinate-valid paint, regardless of object identity. */
export function primerPaintMatchesTemplate(paint: Pick<PrimerDisplayValue, 'template'> | null | undefined, sequenceId: Molecule['id'] | null | undefined, molecule: Pick<Molecule, 'sequence' | 'circular'> | null | undefined): boolean {
  const template = paint?.template;
  return !!template && !!molecule && template.id === sequenceId
    && template.sequence === molecule.sequence && !!template.circular === !!molecule.circular;
}

const PrimerDisplayContext = createContext<PrimerDisplayValue | null>(null);
export default PrimerDisplayContext;
