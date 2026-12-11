import React, { useRef, useState } from "react";
import { useTranslation } from "@molbench/i18n";
import EnzymeViewer, { type EnzymeDiagramData } from "../../components/form/EnzymeViewer";
import FloatingTooltip, { type FloatingTooltipProps } from "./FloatingTooltip";

export type EnzymeTooltipProps = {
  enzyme?: EnzymeDiagramData;
  children?: React.ReactNode;
  svg?: boolean | keyof React.JSX.IntrinsicElements;
  title?: React.ReactNode;
  details?: { title?: React.ReactNode; coordinates?: React.ReactNode; interactions?: readonly React.ReactNode[]; readOnly?: boolean };
  keepClear?: FloatingTooltipProps["keepClear"];
};

// Keep SVG targets in SVG; the diagram is a portal and cannot affect canvas paint bounds.
// The body is structured (title, coordinates, interactions, recognition/cleavage diagram)
// and the popover positions itself so it never covers the hovered cut site.
export default function EnzymeTooltip({
  enzyme,
  children,
  svg = false,
  title,
  details,
  keepClear
}: EnzymeTooltipProps) {
  const { t } = useTranslation("ove");
  const [open, setOpen] = useState(false);
  const targetRef = useRef<Element>(null);
  const tag: string = typeof svg === "string" ? svg : svg ? "g" : "span";
  const info = details || (title ? { title: String(title) } : undefined);
  // The interaction list is read from the live locale here so a language switch updates
  // it (a label may keep its props while the tooltip re-renders).
  const interactionItems = open && info
    ? info.interactions ||
      (info.readOnly
        ? []
        : String(t("cutsiteInteractions"))
            .split("\n")
            .map(line => line.trim())
            .filter(Boolean))
    : [];
  const openTooltip = () => {
    setOpen(true);
  };
  const closeTooltip = () => setOpen(false);
  const targetProps = {
    ref: targetRef,
    className: "ve-enzyme-tooltip-target",
    onMouseEnter: openTooltip,
    onMouseLeave: closeTooltip,
    // The @teselagen withHover target (SVG <g> on the circular map) calls
    // stopPropagation in its own mouse-leave, which swallows the bubbling leave above it.
    // A capture-phase mouseout that only closes when the pointer really left the target
    // subtree keeps the tooltip closing regardless of that propagation stop.
    onMouseOutCapture: (event: React.MouseEvent<Element>) => {
      const next = event.relatedTarget;
      if (next instanceof Node && event.currentTarget.contains(next)) return;
      closeTooltip();
    }
  };
  return (
    <React.Fragment>
      {React.createElement(tag, targetProps, children)}
      {open && (
        <FloatingTooltip open targetRef={targetRef} keepClear={keepClear} className="ve-enzyme-tooltip">
          <div className="ve-enzyme-tooltip-body">
            {info && info.title && <div className="ve-enzyme-tooltip-title">{info.title}</div>}
            {info && info.coordinates && (
              <div className="ve-enzyme-tooltip-coordinates">{info.coordinates}</div>
            )}
            {interactionItems.length > 0 && (
              <div className="ve-enzyme-tooltip-interactions">
                <div className="ve-enzyme-tooltip-heading">{t("annotationInteractions")}</div>
                <ul>
                  {interactionItems.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <EnzymeViewer enzyme={enzyme} />
          </div>
        </FloatingTooltip>
      )}
    </React.Fragment>
  );
}
