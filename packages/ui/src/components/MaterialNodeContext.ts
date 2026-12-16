import { createContext } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type { ReferenceObservation } from '@molbench/core/document/index';

import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
type Source = ValidatedProject['strategy']['sources'][number];

interface MaterialNodeActions {
  onContextMenu?: (event: MouseEvent<HTMLElement>, sourceId: Source['id'], canExtend: boolean) => void;
  failedSourceId?: Source['id'] | null;
  error?: string | null;
  references?: readonly ReferenceObservation[];
  referenceRootLabels?: ReadonlyMap<string, string>;
  renderReferenceActions?: (sourceId: Source['id'], observation: ReferenceObservation | undefined, close: () => void) => ReactNode;

}

// Transient workbench actions and replay errors are not biological project data.
export const MaterialNodeContext = createContext<MaterialNodeActions | null>(null);
