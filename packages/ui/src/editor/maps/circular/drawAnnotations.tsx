import React from "react";
import { DrawingOverlayNodes } from "./OverlayContext.ts";
import type { AnnotationGlyph, AnnotationTrackLayout } from "./annotationLayout.ts";
import Feature from "./Feature";
import Primer from "./Primer";
import Orf from "./Orf";
import { CircularDnaSequence } from "./CircularDnaSequence";
import { DetailCuts } from "./DetailCuts.tsx";
import CutsitePaths from "./CutsitePaths.tsx";

type ArcTrack = Exclude<AnnotationTrackLayout, { annotationType: "cutsite" }>;
type Emphasis = { hovered?: boolean; selected?: boolean };

type PaintOptions = { standalone: boolean; scale: number };

export default function AnnotationTrack({ layout, standalone, scale }: PaintOptions & { layout: AnnotationTrackLayout }) {
  if (layout.annotationType === "cutsite") {
    return <g className="veAnnotations-cutsite">
      {layout.detailRows ? <DetailCuts standalone={standalone} glyphs={layout.glyphs} rows={layout.detailRows} /> : <CutsitePaths standalone={standalone} glyphs={layout.glyphs} />}
    </g>;
  }
  const overlayNodes = new Map<string, React.ReactElement<Emphasis>>();
  const nodes = layout.glyphs.map((glyph, index) => {
    const node = <DrawAnnotation standalone={standalone} scale={scale} key={index} layout={layout} glyph={glyph} />;
    const { drawingId, id } = glyph.annotation;
    if (!standalone && !layout.noHover) overlayNodes.set(String(drawingId ?? id), node);
    return node;
  });
  return <g className={"veAnnotations-" + layout.annotationType}>
    {nodes}
    {!standalone && <DrawingOverlayNodes nodes={overlayNodes} />}
  </g>;
}

const DrawAnnotation = React.memo(function DrawAnnotation({
  layout, glyph, hovered, selected, standalone, scale
}: Emphasis & PaintOptions & { layout: ArcTrack; glyph: AnnotationGlyph }) {
  const { annotationType, annotationHeight, annotationProps, noTitle } = layout;
  const { annotation, annotationRadius, titleText, classNames, segments } = glyph;
  function paint(segment: AnnotationGlyph['segments'][number]) {
    const { totalAngle, flipText, color } = segment;
    switch (annotationType) {
      case 'primer':
        if (!segment.primer) throw new Error('A primer requires a fitted symbol.');
        return <Primer radius={annotationRadius} totalAngle={totalAngle} primer={segment.primer} span={annotation.span}
          forward={!!annotation.forward} ambiguous={annotation.mapPrimerAmbiguous} scale={scale} standalone={standalone} />;
      case 'dnaSequences':
        if (annotation.letter === undefined) throw new Error('A DNA glyph requires a base.');
        return <CircularDnaSequence radius={annotationRadius} totalAngle={totalAngle} flipText={flipText}
          letter={annotation.letter} sourceColor={annotation.sourceColor} showSeqText={annotationProps?.showSeqText}
          showDnaColors={annotationProps?.showDnaColors} showReverseSequence={annotationProps?.showReverseSequence} />;
      case 'orf':
        return <Orf radius={annotationRadius} annotationHeight={annotationHeight} totalAngle={totalAngle} color={color} />;
      default:
        return <Feature radius={annotationRadius} annotationHeight={annotationHeight} totalAngle={totalAngle} color={color}
          isPart={annotationType === 'part'} arrowheadType={annotation.arrowheadType} overlapsSelf={annotation.overlapsSelf}
          revTransform={segment.revTransform} flipText={flipText}
          ellipsizedName={segment.ellipsizedName} containsLocations={segment.containsLocations} />;
    }
  }
  return <>{segments.map((segment, index) => (
    <g
      key={index}
      transform={segment.transform}
      {...!standalone && {
        'data-drawing-hit': annotation.drawingId,
        'data-annotation-id': annotation.id,
        'data-title': noTitle ? undefined : titleText,
        ...avoidOverlapWith,
        style: noTitle ? undefined : { cursor: "pointer" }
      }}
      className={standalone ? undefined : `${classNames}${hovered || selected ? " veAnnotationHovered" : ""}`}
    >
      {!standalone && !noTitle && <g style={{ display: "none" }}>{titleText}</g>}
      {paint(segment)}
    </g>
  ))}</>;
});

export const avoidOverlapWith = {
  "data-avoid": ".topLevelLabelGroup",
  "data-avoid-backup": ".veLabel.veAnnotationHovered"
};
