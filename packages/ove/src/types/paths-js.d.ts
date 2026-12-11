declare module "paths-js/path" {
  export interface ArcOptions {
    rx: number; ry: number; xrot: number;
    largeArcFlag: 0 | 1; sweepFlag: 0 | 1;
    x: number; y: number;
  }
  export interface PathBuilder {
    moveto(x: number, y: number): PathBuilder;
    lineto(x: number, y: number): PathBuilder;
    arc(options: ArcOptions): PathBuilder;
    arc(rx: number, ry: number, xrot: number, largeArcFlag: 0 | 1, sweepFlag: 0 | 1, x: number, y: number): PathBuilder;
    closepath(): PathBuilder;
    print(): string;
  }
  export default function Path(): PathBuilder;
}

declare module "paths-js/sector" {
  import type { PathBuilder } from "paths-js/path";
  export default function sector(options: {
    center: readonly [number, number];
    r: number; R: number; start: number; end: number;
  }): { path: PathBuilder };
}
