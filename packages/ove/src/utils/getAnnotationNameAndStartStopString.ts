import { t } from "@molbench/i18n";
import type { Annotation } from "@molbench/protocol/schema";
import type { DrawingRange } from "../drawing/index.tsx";

type NativeRange = Pick<DrawingRange, "start" | "end">;
type RangeFlags = Pick<DrawingRange, "overlapsSelf" | "isWrappedAddon">;
export type AnnotationTitleInput = NativeRange & RangeFlags & Pick<Annotation, "name" | "type"> & {
  message?: string;
  annotationTypePlural?: string;
  recognitionSiteRange?: NativeRange;
  topSnipPosition?: number | null;
  bottomSnipPosition?: number | null;
  primerQuery?: boolean;
  primerBindingRange?: NativeRange;
};
import { getAnnotationLabel, getSingular } from "./annotationTypes";
import { cutsiteCoordinates } from "./cutsiteDisplay";

export default function getAnnotationNameAndStartStopString(
  {
    name,
    start,
    end,
    type,
    message,
    annotationTypePlural,
    recognitionSiteRange,
    topSnipPosition,
    bottomSnipPosition,
    overlapsSelf,
    isWrappedAddon,
    primerQuery,
    primerBindingRange
  }: AnnotationTitleInput,
  { startText, isProtein, readOnly }: { startText?: string; isProtein?: boolean; readOnly?: boolean } = {}
) {
  const typeToUse = annotationTypePlural
    ? getAnnotationLabel(getSingular(annotationTypePlural)) + (annotationTypePlural === "features" ? ` (${type})` : "")
    : "";

  if (primerBindingRange) {
    start = primerBindingRange.start;
    end = primerBindingRange.end;
  } else if (isWrappedAddon) {
    const oldEnd = end;
    end = start - 1;
    start = oldEnd + 1;
  }

  const interactionInstructions = primerQuery ? "\n" + t("ove:temporaryQuery") : readOnly
    ? ""
    : "\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n" + t("ove:annotationInteractions") + "\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
      + t(annotationTypePlural === "cutsites" ? "ove:cutsiteInteractions" : "ove:annotationEditInteractions");

  // A cut site is a strand boundary plus a recognition base range; its paint
  // start/end are neither, so report the two coordinates a user can act on.
  const isCutsite = annotationTypePlural === "cutsites";
  const coordinates = isCutsite
    ? cutsiteCoordinates({ recognitionSiteRange, topSnipPosition, bottomSnipPosition })
    : `${t("ove:start")}: ${isProtein ? (start + 3) / 3 : start + 1} ${t("ove:end")}: ${isProtein ? (end + 1) / 3 : end + 1}`;

  return `${startText ? startText : ""} ${typeToUse ? typeToUse + " -" : ""} ${name ? name : ""} - ${coordinates} ${overlapsSelf ? t("ove:annotationOverlapsSelf") : ""}${message ? "\n" + message : ""}${interactionInstructions}`;
}
