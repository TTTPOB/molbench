import { useTranslation } from "@molbench/i18n";
import React from "react";
import { mapCountBadge } from "@molbench/core/editor/annotationLabelLayout";
import { labelTextColor } from "@molbench/core/editor/cutsitePaint";
import { DrawingOverlayNodes } from "../OverlayContext.ts";
import { avoidOverlapWith } from "../drawAnnotations.tsx";
import type { LabelLayout, LabelRow } from "./labelLayout.ts";

export default function Labels({ layout, standalone = false }: { layout: LabelLayout; standalone?: boolean }) {
  if (layout.compactLabelIds) return null;
  const { rows, rotationRadians, fontWidth, fontSize, labelLineIntensity } = layout;
  const overlayNodes = new Map<string, React.ReactElement<{ hovered?: boolean; selected?: boolean }>>();
  const nodes = rows.map((row, i) => {
    const node = <DrawLabelGroup key={i} index={i} {...{ row, standalone, fontWidth, fontSize, labelLineIntensity }} />;
    if (!standalone && !row.multipleLabels) overlayNodes.set(String(row.label.annotation.drawingId ?? row.label.id), node);
    return node;
  });
  return (
    <g className="veLabels" transform={`rotate(-${(rotationRadians * 180) / Math.PI})`}>
      {nodes}
      {!standalone && <DrawingOverlayNodes nodes={overlayNodes} />}
    </g>
  );
}

type DrawLabelGroupProps = Pick<LabelLayout, "fontWidth" | "fontSize" | "labelLineIntensity"> & {
  row: LabelRow;
  standalone: boolean;
  index: number;
  hovered?: boolean;
  selected?: boolean;
};

function DrawLabelGroup({ index, row, standalone, fontWidth, fontSize, labelLineIntensity, hovered, selected }: DrawLabelGroupProps) {
  const { t } = useTranslation("ove");
  const { label, hits, fullText, text, labelLength, labelXStart, textYStart, groupCount, groupBadgeWidth,
    groupX, boxTop, boxHeight, innerPoint, outerPoint, leaderEnd } = row;
  const hit = standalone ? undefined : { "data-drawing-hit": label.annotation.drawingId, "data-title": label.title || fullText };
  const labelClass = standalone ? undefined : ` veLabelText veLabel veCircularViewLabelText `;
  const line = (
    <polyline
      key="labelLine"
      points={`${innerPoint.x},${innerPoint.y} ${outerPoint.x},${outerPoint.y} ${leaderEnd.x},${leaderEnd.y} `}
      stroke="black"
      fill="none"
      strokeWidth={hovered ? 2 : 1}
      className="veLabelLine"
      style={{ opacity: hovered ? 1 : labelLineIntensity, stroke: label.color || "black" }}
    />
  );

  if (row.multipleLabels) {
    return <g>
      {line}
      <g {...(!standalone && { className: "veCircularLabelGroup", role: "button", tabIndex: 0, "aria-haspopup": "menu" as const,
        "aria-expanded": false, "aria-label": t("ove:annotationGroup.expand", { count: hits.length }), "data-drawing-group": index })}>
        <rect {...mapCountBadge.frame} className="veCircularLabelGroupBadge" x={groupX} y={boxTop}
          width={groupBadgeWidth} height={boxHeight} rx={boxHeight / 2} />
        <text x={groupX + mapCountBadge.padding + (standalone ? fontWidth / 2 : 0)} y={textYStart} fill={mapCountBadge.ink} className="veCircularLabelGroupCount"
          fontSize={fontSize}>{groupCount}</text>
        {!standalone && <g transform={`translate(${groupX + groupBadgeWidth - fontWidth * 0.65}, ${boxTop + boxHeight / 2})`}>
          <path fill={mapCountBadge.ink} className="veCircularLabelGroupArrow" d={`M ${-fontWidth * 0.22} ${-fontWidth * 0.32} L ${fontWidth * 0.3} 0 L ${-fontWidth * 0.22} ${fontWidth * 0.32} Z`} />
        </g>}
      </g>
      <text x={labelXStart} y={textYStart} className={labelClass}
        {...hit}
        fill={label.color || "black"} fontSize={fontSize}>{text}</text>
    </g>;
  }

  const ink = label.chip ? labelTextColor(label.color) : label.color || "black";
  const emphasisWidth = selected ? 2 : 1;
  const content = [
    !standalone && <g {...{ hidden: true }} style={{ display: "none" }} key="labeltitle">
      {label.title || fullText}
    </g>,
    label.chip && (
      <React.Fragment key="chip">
        {label.goldenGate && (
          <rect
            data-map-chip-golden-gate={label.id}
            x={labelXStart - 5}
            y={boxTop - 2}
            width={labelLength + 10}
            height={boxHeight + 4}
            rx={4.5}
            fill="none"
            stroke={label.color}
            strokeWidth={1}
            strokeDasharray="2 1.6"
            pointerEvents="none"
          />
        )}
        <rect
          data-map-chip={label.id}
          x={labelXStart - 3}
          y={boxTop}
          width={labelLength + 6}
          height={boxHeight}
          rx={3}
          fill={label.color}
          pointerEvents="none"
        />
        {(hovered || selected) && (
          <rect
            data-map-chip-emphasis={label.id}
            x={labelXStart - 4.5}
            y={boxTop - 1.5}
            width={labelLength + 9}
            height={boxHeight + 3}
            rx={4.5}
            fill="none"
            stroke={ink}
            strokeWidth={emphasisWidth}
            pointerEvents="none"
          />
        )}
      </React.Fragment>
    ),
    <text
      key="text"
      {...(!standalone && { ...avoidOverlapWith, "data-annotation-id": label.annotation.id,
        "data-title": label.title || fullText })}
      x={labelXStart}
      className={
        standalone ? undefined : labelClass + label.className + (hovered ? " veAnnotationHovered" : "")
      }
      y={textYStart}
      fontSize={fontSize}
      fontStyle={label.fontStyle}
      color={hovered ? ink : undefined}
      fill={ink}
    >
      {text}
    </text>,
    line
  ];

  return <g {...hit}>{content}</g>;
}
