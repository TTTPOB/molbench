import React from "react";
import type { CutsiteGlyph } from "./CutsitePaths.tsx";
import { useDrawingOverlay } from "../drawing/OverlayContext.ts";
import { cutLineColor } from "@molbench/core/editor/cutsitePaint";

// A map has no bases, so its cut tick is the only position hint and it stays visible. It
// keeps the enzyme colour (the dark version the sequence row uses) and shows a wider,
// white-edged version while the site is hovered or selected.
type CutsiteProps = Pick<CutsiteGlyph, "id" | "labelColor" | "radius"> & {
  annotationHeight: CutsiteGlyph["height"];
  drawingId?: CutsiteGlyph["id"];
};

function CutsiteComponent({
  annotationHeight,
  radius,
  labelColor,
  id,
  drawingId = id
}: CutsiteProps) {
  const { hoveredId, selectedIds } = useDrawingOverlay();
  const emphasized = hoveredId === drawingId || !!(selectedIds && selectedIds[drawingId]);
  const color = cutLineColor(labelColor);
  return (
    <rect
      className={"veCutsite" + (emphasized ? " veCutsiteEmphasized" : "")}
      data-map-cutsite={id}
      data-map-cutsite-color={color}
      data-map-cutsite-emphasized={emphasized ? "true" : undefined}
      width={emphasized ? 3 : 2}
      x={emphasized ? -1 : 0}
      y={-radius - 4}
      height={annotationHeight}
      fill={color}
      stroke={emphasized ? "#ffffff" : "none"}
      strokeWidth={emphasized ? 1 : 0}
    />
  );
}

export default React.memo(CutsiteComponent);
