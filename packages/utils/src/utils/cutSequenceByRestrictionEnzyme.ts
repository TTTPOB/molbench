import type { CatalogEntry } from './enzymeCatalog.ts';
type UpstreamGeometry = Pick<Extract<CatalogEntry, { cutType: 1 }>, 'cutType' | 'usForward' | 'usReverse'>
  | (Pick<Extract<CatalogEntry, { cutType: 0 }>, 'cutType'> & Pick<CatalogEntry, 'usForward' | 'usReverse'>);
export type MatcherEnzyme = Pick<CatalogEntry, 'name' | 'site' | 'topSnipOffset' | 'bottomSnipOffset'> & UpstreamGeometry & Partial<Pick<CatalogEntry, 'cutKnown' | 'commercial' | 'cuts'>> & { forwardRegex: string; reverseRegex: string };
type MatcherRange = ReturnType<typeof import('@molbench/protocol/coordinates').toOve>;
export interface MatcherCutsite {
  id: string; start: number; end: number; topSnipPosition: number | null; bottomSnipPosition: number | null;
  topSnipBeforeBottom: boolean; overhangBps: string; overhangSize: number; upstreamTopBeforeBottom: boolean;
  upstreamTopSnip: number | null; upstreamBottomSnip: number | null; annotationTypePlural: string;
  recognitionSiteRange: MatcherRange; forward: boolean; name: string; restrictionEnzyme: MatcherEnzyme;
  numberOfSites?: number; annotationType?: string; labelColor?: string | null; labelClassname?: string;
}
type MatchResults = MatcherCutsite[] & { error?: string };
interface ScanRanges { forward?: readonly (readonly number[])[]; reverse?: readonly (readonly number[])[]; forwardSubject?: string; reverseSubject?: string; reverseSequence?: string }
import { t } from "@molbench/i18n/runtime";
// Mature TeselaGen sequence-utils matcher shared by full and local scans.
// This module owns local scan windows, stable view IDs and forward-template cut coordinates.
import { assign } from "lodash-es";
let cutsiteSerial = 0;
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';

import { getSequenceWithinRange, normalizePositionByRangeLength, reversePositionInRange } from '@molbench/utils/coordinates';

export default function cutSequenceByRestrictionEnzyme(
  pSequence: string,
  circular: boolean,
  restrictionEnzyme: MatcherEnzyme,
  scanRanges?: ScanRanges
): MatchResults {
  if (
    restrictionEnzyme.forwardRegex.length === 0 ||
    restrictionEnzyme.reverseRegex.length === 0
  ) {
    const returnArray: MatchResults = [];
    returnArray.error =
      t("ove:restrictionSiteTooShort");
    return returnArray;
  }
  const forwardRegExpPattern = new RegExp(restrictionEnzyme.forwardRegex, "ig");
  const sequence = pSequence;

  const cutsitesForward = cutSequence(
    forwardRegExpPattern,
    restrictionEnzyme,
    sequence,
    circular,
    scanRanges?.forward,
    scanRanges?.forwardSubject
  );
  let cutsitesReverse: MatcherCutsite[] = [];
  if (restrictionEnzyme.forwardRegex !== restrictionEnzyme.reverseRegex) {
    const revSequence = scanRanges?.reverseSequence ?? getReverseComplementSequenceString(sequence);
    cutsitesReverse = cutSequence(
      forwardRegExpPattern,
      restrictionEnzyme,
      revSequence,
      circular,
      scanRanges?.reverse,
      scanRanges?.reverseSubject
    );
    cutsitesReverse = cutsitesReverse.map(cutsite => {
      return reverseAllPositionsOfCutsite(cutsite, sequence.length);
    });
  }
  return cutsitesForward.concat(cutsitesReverse);

  function reverseAllPositionsOfCutsite(cutsite: MatcherCutsite, rangeLength: number): MatcherCutsite {
    cutsite.start = reversePositionInRange(cutsite.start, rangeLength, false);
    cutsite.end = reversePositionInRange(cutsite.end, rangeLength, false);
    if (cutsite.topSnipPosition !== null) cutsite.topSnipPosition = reversePositionInRange(
      cutsite.topSnipPosition,
      rangeLength,
      true
    );
    if (cutsite.bottomSnipPosition !== null) cutsite.bottomSnipPosition = reversePositionInRange(
      cutsite.bottomSnipPosition,
      rangeLength,
      true
    );
    if (restrictionEnzyme.cutType === 1) {
      if (cutsite.upstreamTopSnip !== null) cutsite.upstreamTopSnip = reversePositionInRange(
        cutsite.upstreamTopSnip, rangeLength, true
      );
      if (cutsite.upstreamBottomSnip !== null) cutsite.upstreamBottomSnip = reversePositionInRange(
        cutsite.upstreamBottomSnip, rangeLength, true
      );
    }
    cutsite.recognitionSiteRange.start = reversePositionInRange(
      cutsite.recognitionSiteRange.start,
      rangeLength,
      false
    );
    cutsite.recognitionSiteRange.end = reversePositionInRange(
      cutsite.recognitionSiteRange.end,
      rangeLength,
      false
    );
    return assign({}, cutsite, {
      start: cutsite.end,
      end: cutsite.start,
      overhangBps: getReverseComplementSequenceString(cutsite.overhangBps),
      topSnipPosition: cutsite.bottomSnipPosition,
      bottomSnipPosition: cutsite.topSnipPosition,
      upstreamTopSnip: cutsite.upstreamBottomSnip,
      upstreamBottomSnip: cutsite.upstreamTopSnip,
      upstreamTopBeforeBottom: !!cutsite.upstreamTopBeforeBottom,
      topSnipBeforeBottom: !!cutsite.topSnipBeforeBottom,
      recognitionSiteRange: {
        start: cutsite.recognitionSiteRange.end,
        end: cutsite.recognitionSiteRange.start
      },
      forward: false
    });
  }
}

function cutSequence(
  forwardRegExpPattern: RegExp,
  restrictionEnzyme: MatcherEnzyme,
  sequence: string,
  circular: boolean,
  scanRanges?: readonly (readonly number[])[],
  sharedSubject?: string
): MatcherCutsite[] {
  const restrictionCutSites: MatcherCutsite[] = [];
  let restrictionCutSite: MatcherCutsite;
  const recognitionSiteLength = restrictionEnzyme.site.length;
  const originalSequence = sequence;
  const originalSequenceLength = sequence.length;
  if (circular) {
    //if the sequence is circular, we send in double the sequence
    //we'll deduplicate the results afterwards!
    sequence = sharedSubject ?? sequence + sequence;
  }
  const currentSequenceLength = sequence.length;

  // The same overlapping matcher serves full scans and local recognition-start
  // windows. Retain complete-template coordinates and real cut/overhang context.
  const starts = function* () {
    for (const [from, to] of scanRanges || [[0, currentSequenceLength]]) {
      let cursor = from;
      const subject = sequence.slice(from, Math.min(currentSequenceLength, to + recognitionSiteLength - 1));
      let index = subject.search(forwardRegExpPattern);
      while (index !== -1 && cursor + index < to) {
        yield cursor + index;
        cursor += index + 1;
        index = subject.slice(cursor - from).search(forwardRegExpPattern);
      }
    }
  };
  for (const recognitionStart of starts()) {
    // Only the first circular copy owns a recognition site; cuts may cross its origin.
    if (recognitionStart >= originalSequenceLength) continue;
    const matchIndex = recognitionStart;
    const startIndex = 0;
    const recognitionSiteRange = { start: matchIndex + startIndex, end: matchIndex + recognitionSiteLength - 1 + startIndex };
    let start; //start and end should fully enclose the enzyme snips and the recognition site!
    let end;
    let upstreamTopSnip: number | null = null; //upstream top snip position
    let upstreamBottomSnip: number | null = null; //upstream bottom snip position
    let upstreamTopBeforeBottom = false;
    let topSnipPosition: number | null = null; //downstream top snip position
    let bottomSnipPosition: number | null = null; //downstream bottom snip position
    let topSnipBeforeBottom = false;

    let fitsWithinSequence = false;
    const rawCutBoundaries: number[] = [];
    // pydna reports a linear cut only when both strand boundaries are strictly
    // inside the molecule (Bio.Restriction._drop keeps 1 < 1-based <= length),
    // so a cut on the first/last boundary would show a cut digestion never makes.
    const cutsFitSequence = (topBoundary: number, bottomBoundary: number) =>
      circular ||
      (topBoundary > 0 && bottomBoundary > 0 &&
        topBoundary < originalSequenceLength && bottomBoundary < originalSequenceLength);

    start = recognitionSiteRange.start; //this might change later on!

    end = recognitionSiteRange.end; //this might change later on!

    const { topSnipOffset, bottomSnipOffset } = restrictionEnzyme;
    if (typeof topSnipOffset !== 'number' || typeof bottomSnipOffset !== 'number' || !Number.isInteger(topSnipOffset) || !Number.isInteger(bottomSnipOffset)) {
      if (end >= currentSequenceLength) continue;
      recognitionSiteRange.start = normalizePositionByRangeLength(start, originalSequenceLength, false);
      recognitionSiteRange.end = normalizePositionByRangeLength(end, originalSequenceLength, false);
      restrictionCutSites.push({ id: 'cutsite-' + cutsiteSerial++,
        start: recognitionSiteRange.start, end: recognitionSiteRange.end, recognitionSiteRange,
        topSnipPosition: null, bottomSnipPosition: null, upstreamTopSnip: null, upstreamBottomSnip: null,
        topSnipBeforeBottom: false, upstreamTopBeforeBottom: false, overhangBps: '', overhangSize: 0,
        annotationTypePlural: 'cutsites', forward: true, name: restrictionEnzyme.name, restrictionEnzyme });
      continue;
    }

    //we need to get the snip sites, top and bottom for each of these cut sites
    //as well as all of the bp's between the snip sites

    //if the cutsite is type 1, it cuts both upstream and downstream of its recognition site (cutsite type 0's cut only downstream)
    if (restrictionEnzyme.cutType === 1) {
      //double cutter, add upstream cutsite here
      upstreamTopSnip = recognitionSiteRange.end - restrictionEnzyme.usForward;
      upstreamBottomSnip =
        recognitionSiteRange.end - restrictionEnzyme.usReverse;
      if (cutsFitSequence(upstreamTopSnip, upstreamBottomSnip)) {
        fitsWithinSequence = true;
        rawCutBoundaries.push(upstreamTopSnip, upstreamBottomSnip);
        upstreamTopBeforeBottom = upstreamTopSnip < upstreamBottomSnip;
        upstreamTopSnip = normalizePositionByRangeLength(
          upstreamTopSnip,
          originalSequenceLength,
          true
        );
        upstreamBottomSnip = normalizePositionByRangeLength(
          upstreamBottomSnip,
          originalSequenceLength,
          true
        );
      } else {
        upstreamTopSnip = null;
        upstreamBottomSnip = null;
      }
    }

    let cutRange = { start: -1, end: -1 };
    //add downstream cutsite here
    topSnipPosition =
      recognitionSiteRange.start + topSnipOffset;
    bottomSnipPosition =
      recognitionSiteRange.start + bottomSnipOffset;
    if (cutsFitSequence(topSnipPosition, bottomSnipPosition)) {
      fitsWithinSequence = true;
      rawCutBoundaries.push(topSnipPosition, bottomSnipPosition);
      topSnipBeforeBottom = topSnipPosition <= bottomSnipPosition;
      const normalizedTop: number = normalizePositionByRangeLength(
        topSnipPosition,
        originalSequenceLength,
        true
      );
      const normalizedBottom: number = normalizePositionByRangeLength(
        bottomSnipPosition,
        originalSequenceLength,
        true
      );
      topSnipPosition = normalizedTop;
      bottomSnipPosition = normalizedBottom;
      if (normalizedTop !== normalizedBottom) {
        //there is only a cut range if the snips don't snip at the exact same spot on top and bottom
        cutRange = topSnipBeforeBottom
          ? {
              start: topSnipPosition,
              end: normalizePositionByRangeLength(
                bottomSnipPosition - 1,
                originalSequenceLength, false
              )
            }
          : {
              start: bottomSnipPosition,
              end: normalizePositionByRangeLength(
                topSnipPosition - 1,
                originalSequenceLength, false
              )
            };
      }
    } else {
      topSnipPosition = null;
      bottomSnipPosition = null;
    }

    if (fitsWithinSequence) {
      // Paint encloses actual cut boundaries, including signed offsets before a site.
      start = Math.min(recognitionSiteRange.start, ...rawCutBoundaries);
      end = Math.max(recognitionSiteRange.end, ...rawCutBoundaries.map(boundary => boundary - 1));
      if (circular) {
        start = normalizePositionByRangeLength(start, originalSequenceLength, false);
        end = normalizePositionByRangeLength(end, originalSequenceLength, false);
      }
    }

    if (
      fitsWithinSequence &&
      start >= 0 &&
      end >= 0 &&
      start < originalSequenceLength &&
      end < currentSequenceLength
    ) {
      //only push cutsites onto the array if they are fully contained within the boundaries of the sequence!
      //and they aren't duplicated
      start = normalizePositionByRangeLength(
        start,
        originalSequenceLength,
        false
      );
      end = normalizePositionByRangeLength(end, originalSequenceLength, false);
      recognitionSiteRange.start = normalizePositionByRangeLength(
        recognitionSiteRange.start,
        originalSequenceLength,
        false
      );
      recognitionSiteRange.end = normalizePositionByRangeLength(
        recognitionSiteRange.end,
        originalSequenceLength,
        false
      );
      const overhangBps: string = getSequenceWithinRange(cutRange, originalSequence);

      restrictionCutSite = {
        id: `cutsite-${cutsiteSerial++}`,
        start,
        end,
        topSnipPosition,
        bottomSnipPosition,
        topSnipBeforeBottom,
        overhangBps,
        overhangSize: overhangBps.length,
        upstreamTopBeforeBottom,
        upstreamTopSnip,
        annotationTypePlural: "cutsites",
        upstreamBottomSnip,
        recognitionSiteRange,
        forward: true,
        name: restrictionEnzyme.name,
        restrictionEnzyme
      };
      restrictionCutSites.push(restrictionCutSite);
    }

  }
  return restrictionCutSites;
}
