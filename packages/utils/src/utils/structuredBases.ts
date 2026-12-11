import { clone } from "lodash-es";
import { getRangeLength, getSequenceWithinRange } from '@molbench/utils/coordinates';
import { getComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { bioData } from "@teselagen/sequence-utils";
type InclusiveRange = ReturnType<typeof import('@molbench/protocol/coordinates').toOve>;
type StructuredBase = { b:string; isMatch:boolean; isAmbiguousMatch?:boolean };
interface StructuredBasesInput {
  annotationRange:InclusiveRange;
  forward?:boolean;
  bases?:string;
  start:number;
  end:number;
  fullSequence?:string|null;
  primerBindsOn?:string;
  sequenceLength:number;
}
const { ambiguous_dna_values }:{ambiguous_dna_values:Readonly<Record<string,string|undefined>>} = bioData;

/** Preserve the mature inclusive-range primer lettering used by the drawing and edit ports. */
export function getStructuredBases({
  annotationRange,
  forward,
  bases = "",
  start,
  end,
  fullSequence,
  primerBindsOn,
  sequenceLength
}:StructuredBasesInput) {
  const annLen = getRangeLength({ start, end }, sequenceLength);
  let basesToUse = bases;
  if (bases.length < annLen) {
    if (forward && primerBindsOn === "3prime") {
      const toAddLen = annLen - bases.length;
      for (let index = 0; index < toAddLen; index++) {
        basesToUse = "&" + basesToUse;
      }
    } else if (!forward && primerBindsOn === "5prime") {
      const toAddLen = annLen - bases.length;
      for (let index = 0; index < toAddLen; index++) {
        basesToUse = basesToUse + "&";
      }
    }
  }

  const wrapsOrigin = start > end;
  let aRange;
  if (!wrapsOrigin) {
    aRange = {
      //tnr: this probably needs to be changed in case annotation wraps origin
      start: annotationRange.start - start,
      end: annotationRange.end - start
    };
  } else {
    aRange = {
      start: annotationRange.start === 0 ? sequenceLength - start : 0,
      end:
        annotationRange.start === 0
          ? annLen - 1
          : getRangeLength(annotationRange) - 1
    };
  }

  const r:{aRange:InclusiveRange;basesNoInserts:string;inserts:{bases:string;index:number}[]} = {
    aRange,
    basesNoInserts: basesToUse,
    inserts: []
  };

  const baseLen = basesToUse.length;
  const diffLen = baseLen - annLen;
  if (diffLen > 0) {
    r.basesNoInserts = basesToUse.slice(
      primerBindsOn === "5prime" ? 0 : diffLen,
      primerBindsOn === "5prime" ? annLen : baseLen
    );
    const insertBases = basesToUse.slice(
      primerBindsOn === "5prime" ? annLen : 0,
      primerBindsOn === "5prime" ? baseLen : diffLen
    );

    r.inserts = [
      {
        bases: insertBases,
        index: primerBindsOn === "5prime" ? annLen : 0
      }
    ];
  }
  const basesForRange:string = getSequenceWithinRange(
    aRange,
    forward ? r.basesNoInserts : r.basesNoInserts.split("").reverse().join("")
  );
  const basesNoInsertsWithMetaData:StructuredBase[] = basesForRange.split("").map((b, i) => {
    const indexOfBase = (i + annotationRange.start) % sequenceLength;
    let seqForBase = (fullSequence && fullSequence[indexOfBase]) || "";
    if (!forward) {
      seqForBase = getComplementSequenceString(seqForBase, undefined);
    }
    const isMatch = seqForBase.toLowerCase() === b.toLowerCase();
    const isAmbiguousMatch =
      !isMatch &&
      (ambiguous_dna_values[b.toUpperCase()]?.length ?? 0) > 1 &&
      ambiguous_dna_values[b.toUpperCase()]?.includes(seqForBase.toUpperCase());
    return {
      b,
      isMatch,
      isAmbiguousMatch
    };
  });
  let allBasesWithMetaData:StructuredBase[] = clone(basesNoInsertsWithMetaData);
  if (!forward) {
    allBasesWithMetaData = allBasesWithMetaData.reverse();
  }
  r.inserts
    .sort((a, b) => a.index - b.index)
    .forEach(({ bases, index }) => {
      allBasesWithMetaData.splice(
        index,
        0,
        ...bases.split("").map(b => ({ b, isMatch: false }))
      );
    });

  return {...r,basesNoInsertsWithMetaData,allBasesWithMetaData};
}
