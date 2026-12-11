import React from "react";
import { useTranslation } from "@molbench/i18n";
import { getComplementSequenceString, getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import type { EnzymeDefinition, EnzymeCut } from "@molbench/protocol/schema";
import "./EnzymeViewer.css";

export type EnzymeDiagramData = Pick<EnzymeDefinition, "name" | "site" | "cuts" | "cutKnown"> | { name?: string; site?: undefined };
export type EnzymeViewerProps = { enzyme?: EnzymeDiagramData; reverse?: boolean };


// Catalog cuts are signed inter-base boundaries relative to recognition start.
// Flanking N cells are unspecified sequence, never invented recognition bases.
export default function EnzymeViewer({ enzyme, reverse = false }: EnzymeViewerProps) {
  const { t } = useTranslation("ove");
  // Recorded step cut markers carry strand boundaries, not a recognition catalogue
  // entry. Keep their tooltip informative without inventing recognition bases.
  if (typeof enzyme?.site !== "string" || !enzyme.site) return <span className="ve-enzyme-diagram-note">{t("recognitionNotRecorded")}</span>;
  const recordedCuts = enzyme.cutKnown && enzyme.cuts.every((cut): cut is Required<EnzymeCut> =>
    typeof cut.top === "number" && typeof cut.bottom === "number") ? enzyme.cuts : [];
  const sites = enzyme.site.split("|");
  return <span className="ve-enzyme-diagram">
    {sites.map(recordedSite => {
      const site = reverse ? getReverseComplementSequenceString(recordedSite) : recordedSite;
      const cuts = reverse ? recordedCuts.map(cut => ({ top: site.length - cut.bottom, bottom: site.length - cut.top })) : recordedCuts;
      const low = Math.min(0, ...cuts.flatMap(cut => [cut.top, cut.bottom]));
      const high = Math.max(site.length, ...cuts.flatMap(cut => [cut.top, cut.bottom]));
      const start = low < 0 ? low - 1 : 0, end = high > site.length ? high + 1 : site.length;
      const cell = 10, origin = 28, width = origin + (end - start) * cell + 28;
      const x = (boundary: number) => origin + (boundary - start) * cell;
      const sequence = "N".repeat(-start) + site + "N".repeat(end - site.length);
      const complementarySequence = getComplementSequenceString(sequence, false);
      return <svg key={site} role="img" aria-label={t("enzymeDiagram", { name: enzyme.name, site })} width={width} height={54} viewBox={`0 0 ${width} 54`} style={{ flexShrink: 0, color: "inherit" }}>
        <title>{enzyme.name + " · " + site + " · " + (cuts.length ? cuts.map(cut => `${cut.top} / ${cut.bottom}`).join("; ") : t("cutUnknown"))}</title>
        <desc>{t("enzymeDiagramHelp")}</desc>
        <g fill="currentColor" fontFamily="monospace" fontSize={14} textAnchor="middle">
          <text x={10} y={18}>5′</text><text x={width - 10} y={18}>3′</text>
          <text x={10} y={43}>3′</text><text x={width - 10} y={43}>5′</text>
          {[...sequence].map((base, i) => { const boundary = start + i; const flanking = boundary < 0 || boundary >= site.length;
            return <g key={boundary} opacity={flanking ? .6 : 1}>
              <text data-enzyme-strand="top" data-enzyme-base={boundary} x={x(boundary) + cell / 2} y={18}>{base}</text>
              <text data-enzyme-strand="bottom" data-enzyme-base={boundary} x={x(boundary) + cell / 2} y={43}>{complementarySequence[i]}</text>
            </g>;
          })}
        </g>
        {cuts.map(({ top, bottom }, index) => <path key={index} aria-label={`${top} / ${bottom}`} data-enzyme-cut-top={top} data-enzyme-cut-bottom={bottom}
          d={`M ${x(top)} 3 V 29 H ${x(bottom)} V 49`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />)}
      </svg>;
    })}
    {!recordedCuts.length && <span className="ve-enzyme-diagram-note">{t("cutUnknown")}</span>}
  </span>;
}
