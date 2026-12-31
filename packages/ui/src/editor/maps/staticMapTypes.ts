import type { Identifier } from '@molbench/protocol/schema';
import type { Analysis, RowDisplay, SourceColorRun } from '@molbench/core/editor/types';

/** The caller freezes one material and its already filtered facts at the same content version. */
export interface StaticMapInput {
  readonly sequenceId: Identifier;
  readonly contentVersion: number;
  readonly analysis: Analysis;
  readonly display: RowDisplay;
  /** Prefer names inside sufficiently wide arcs on a circular drawing. */
  readonly internalLabels?: boolean;
  readonly sourceColors?: readonly SourceColorRun[];
  /** Target width in CSS pixels. Height follows the full drawing, including its legend. */
  readonly width: number;
  readonly language: 'zh' | 'en';
  /** A single OpenType face covering the whole map. Defaults to the bundled Noto Sans SC. */
  readonly fontFile?: string;
  readonly textMode: 'text' | 'paths';
}

export type RenderMapSvg = (input: StaticMapInput) => Promise<string>;
