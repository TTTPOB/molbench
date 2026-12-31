import type { Boundary, EnzymeDefinition, Location, Span } from '@molbench/protocol/schema';

/** Canonical recognition and cleavage facts shared by digestion and display. */
export type RestrictionSite = {
  recognition: Location & {parts:[{strand:1|-1;span:Span}]}; top: Boundary | null; bottom: Boundary | null;
  upstreamTop: Boundary | null; upstreamBottom: Boundary | null; enzyme: EnzymeDefinition & {name:string};
  numberOfSites: number; overhang: string; overhangSize: number;
  topBeforeBottom: boolean; upstreamTopBeforeBottom: boolean;
};
