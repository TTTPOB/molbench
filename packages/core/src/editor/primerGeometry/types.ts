import type { DuplexColumn } from '@molbench/protocol/schema';

export interface Rectangle { x: number; y: number; width: number; height: number }
export type Point = [number, number];
export type PrimerRunColumn = DuplexColumn & {
  primer_index: NonNullable<DuplexColumn['primer_index']>;
  displayBase: string;
  x?: number;
};
export type PositionedPrimerColumn = DuplexColumn & {
  primer_index: NonNullable<DuplexColumn['primer_index']> | null;
  displayBase: string;
  x: number;
};
export type PositionedRunColumn = PrimerRunColumn & { x: number };
export interface PrimerGap { left: number; right: number; center: number; span: number }
export interface PrimerRun {
  columns: PrimerRunColumn[];
  anchor: number;
  terminal?: boolean;
  terminalEnd?: 'five' | 'three' | null;
  gap?: PrimerGap | null;
  boundary?: number;
}
export interface PrimerLayer { yOffset: number; length?: number }
export interface IntervalSearch<Value> { search(start: number, end: number): Value[] }
export interface PrimerIntervalIndex extends IntervalSearch<PrimerLayer> {
  insert(start: number, end: number, value: PrimerLayer): unknown;
}
export type MeasureText = (value: string, fontFamily: string, fontSize: number) => number;
export interface PrimerLabel {
  [key: string]: unknown;
  text: string;
  width: number;
  height: number;
  fontSize?: number;
}
export type PositionedPrimerLabel = PrimerLabel & { x: number; y: number };
export type FitPrimerLabel = (available: number) => PrimerLabel | null | undefined;
export interface PrimerArrow {
  direction: number;
  face: number;
  y: number;
  height: number;
  fontSize: number;
  owner?: Rectangle;
  terminal?: boolean;
  points?: Point[];
  bounds?: Rectangle;
}
