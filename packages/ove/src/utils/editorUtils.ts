import { t } from "@molbench/i18n";
import { formatSelectionRange } from "@molbench/utils/selectionPresentation";
import { getRangeLength, getSequenceWithinRange } from '@molbench/utils/coordinates';
import { divideBy3 } from "./proteinUtils";
import { getInsertBetweenVals } from '@teselagen/sequence-utils';
import { calculatePercentGC } from '@molbench/utils/sequenceManipulation';
import { normalizePositionByRangeLength } from '@molbench/utils/coordinates';

import type { DrawingRange } from '../drawing/index.tsx';
import type { SyntheticEvent } from 'react';
type SelectionMessageOptions = {
  caretPosition?: number; selectionLayer?: DrawingRange; customTitle?: string; sequenceLength: number;
  sequenceData?: { sequence: string }; showGCContent?: boolean; GCDecimalDigits?: number;
  isProtein?: boolean; showAminoAcidUnitAsCodon?: boolean;
};
export function getSelectionMessage({
  caretPosition = -1,
  selectionLayer = { start: -1, end: -1 },
  customTitle,
  sequenceLength,
  sequenceData,
  showGCContent, //these are only passed in for the status bar
  GCDecimalDigits, //these are only passed in for the status bar
  isProtein,
  showAminoAcidUnitAsCodon
}: SelectionMessageOptions) {
  let _selectionLayer = selectionLayer;
  const isSelecting = selectionLayer.start > -1;
  if (isSelecting) {
    _selectionLayer = getSelFromWrappedAddon(selectionLayer, sequenceLength);
    const length = getRangeLength(_selectionLayer, sequenceLength);
    const GCContent = (numDecimalDigits = 0) => {
      if (!sequenceData) throw new Error('GC content requires sequence data.');
      return calculatePercentGC(
        getSequenceWithinRange(_selectionLayer, sequenceData.sequence)
      ).toFixed(numDecimalDigits);
    };
    const seqLen = divideBy3(length, isProtein);
    return formatSelectionRange({
      customTitle, length: seqLen, isProtein, showAminoAcidUnitAsCodon,
      start: divideBy3(_selectionLayer.start, isProtein) + 1,
      end: divideBy3(_selectionLayer.end + 1, isProtein)
    }) + (showGCContent && !isProtein ? ` (${GCContent(GCDecimalDigits)}% GC)` : "");
  } else if (caretPosition > -1) {
    const insertBetween = getInsertBetweenVals(
      caretPosition,
      _selectionLayer,
      sequenceLength
    );
    return t("ove:caretBetween", {
      unit: isProtein ? (showAminoAcidUnitAsCodon ? "codons" : "AAs") : t("ove:bases"),
      start: isProtein ? divideBy3(insertBetween[0], true) : insertBetween[0],
      end: isProtein ? divideBy3(insertBetween[1] + 2, true) : insertBetween[1]
    });
  } else {
    return t("ove:noSelection");
  }
}

export function preventDefaultStopPropagation(e?: Pick<SyntheticEvent, 'stopPropagation' | 'preventDefault'> | null) {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }
}

export function getSelFromWrappedAddon(selectionLayer: DrawingRange, sequenceLength: number) {
  const selToUse = {
    ...selectionLayer
  };
  if (selectionLayer.isWrappedAddon) {
    const oldEnd = selToUse.end;
    selToUse.end = normalizePositionByRangeLength(
      selToUse.start - 1,
      sequenceLength,
      undefined
    );
    selToUse.start = normalizePositionByRangeLength(oldEnd + 1, sequenceLength, undefined);
    delete selToUse.isWrappedAddon;
  }
  return selToUse;
}
