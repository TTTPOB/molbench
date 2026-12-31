import { t } from '@molbench/i18n';
import { contiguousSpan, splitSpan, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import type { Location, CoordinateContext } from '@molbench/protocol/coordinates';
import { cdsCheckStatus, type analyzeEditBiology, type analyzeTerminalOverlaps } from '@molbench/core/biologicalChecks';

type EditChecks = ReturnType<typeof analyzeEditBiology>;
type PrimerCheck = EditChecks['primerBinding'][number];
type DisplayChecks = Pick<EditChecks, 'cds' | 'downstream'> & {
  primerBinding: Array<PrimerCheck & { hypothesis?: Pick<PrimerCheck, 'annealingSequence' | 'beforeLocations' | 'afterLocations'> }>;
};
type OverlapPair = ReturnType<typeof analyzeTerminalOverlaps>['pairs'][number];
const checkStatuses = new Set(['in-frame', 'shifted', 'removed', 'unknown', 'lost', 'ambiguous', 'preserved', 'changed', 'added']);
const checkStatusLabel = (status: string) => checkStatuses.has(status) ? t(`collab:editChecks.status.${status}`) : status;
const rangesLabel = (location: Location, context: CoordinateContext) => location.parts.flatMap(part => {
  if (part.boundary) return [String(toDisplay(part.boundary, context).position)];
  const spans = splitSpan(validateSpan(part.span, context), context);
  if (part.strand === -1) spans.reverse();
  return spans.map(span => { const display = toDisplay(span, context); return `${display.start}–${display.end}`; });
}).join(' + ');
const positionListLabel = (positions: number[] | null | undefined) => positions == null ? t('collab:shared.unknown') : positions.length ? positions.join(t('collab:editChecks.listSeparator')) : t('collab:editChecks.noLocations');
const locationsLabel = (locations: PrimerCheck['beforeLocations']) => locations.length ? locations.map(location => t('collab:editChecks.location', {
  ranges: rangesLabel(location.location, location.coordinateContext), strand: t(location.location.parts[0]?.strand === -1 ? 'collab:shared.reverse' : 'collab:shared.forward'),
})).join(t('collab:editChecks.listSeparator')) : t('collab:editChecks.noLocations');
const endLabel = (fragment: OverlapPair['left']) => fragment.end === '3prime' ? '3′' : '5′';
const fragmentLabel = (fragment: OverlapPair['left']) => {
  const span = contiguousSpan(fragment.location, fragment.coordinateContext);
  return fragment.name + t('collab:analysisLabels.fragmentDetail', { v1: fragment.location.parts[0]?.strand === -1 ? t('collab:shared.reverse') : t('collab:shared.forward'), v2: endLabel(fragment) }) + rangesLabel(fragment.location, fragment.coordinateContext) + (span && span.end > fragment.coordinateContext.length ? t('collab:analysisLabels.originSegments') : '');
};

/** Reformat structured biological facts for display; saved labels/explanations stay untouched. */
export function editCheckDisplayRows(checks: DisplayChecks) {
  return [
    ...checks.cds.map(item => ({
      status: cdsCheckStatus(item),
      label: t('collab:editChecks.cds', { name: item.name, frame: item.frame === 'shifted'
        ? t('collab:editChecks.frameShift', { delta: Number(item.lengthDelta) % 3 > 0 ? `+${Number(item.lengthDelta) % 3}` : Number(item.lengthDelta) % 3 })
        : checkStatusLabel(item.frame), startWarning: item.after?.codonStart === null ? t('collab:editChecks.invalidCodonStartWarning')
          : item.after?.translation === null ? ' ' + t('collab:business.CDS_TRANSLATION_UNSUPPORTED')
          : item.after?.startCodonValid === false ? t('collab:editChecks.invalidStart') : '',
        stopsBefore: item.before?.internalStopPositions?.length ?? '?', stopsAfter: item.after?.internalStopPositions?.length ?? '?' }),
      detail: t('collab:editChecks.cdsDetail', {
        name: item.name, frame: checkStatusLabel(item.frame), delta: item.lengthDelta ?? '?',
        before: item.before?.translation ?? t('collab:shared.unknown'), after: item.after?.translation ?? t('collab:shared.unknown'),
        stopsBefore: positionListLabel(item.before?.internalStopPositions), stopsAfter: positionListLabel(item.after?.internalStopPositions),
        start: item.after?.startCodon ?? '?', valid: item.after?.startCodonValid ?? t('collab:shared.unknown'),
        table: item.after?.translationTable ?? '?', codonStart: item.after?.codonStart ?? '?',
        limitation: item.after?.limitation || t('collab:editChecks.removedAnnotation'),
      }),
    })),
    ...checks.primerBinding.map(item => ({
      status: 'checked',
      label: t('collab:editChecks.primer', { name: item.name, status: t(`collab:editChecks.primerStatus.${item.status}`) }),
      detail: t('collab:editChecks.primerDetail', {
        name: item.name, status: checkStatusLabel(item.status),
        binding: item.annealingSequence === null ? t('collab:editChecks.unknownBinding')
          : t('collab:editChecks.binding', { annealing: item.annealingSequence, tail: item.tail === '' ? t('collab:editChecks.knownNoTail') : item.tail }),
        before: locationsLabel(item.beforeLocations), after: locationsLabel(item.afterLocations),
        hypothesis: item.hypothesis ? t('collab:editChecks.hypothesis', {
          sequence: item.hypothesis.annealingSequence, before: locationsLabel(item.hypothesis.beforeLocations), after: locationsLabel(item.hypothesis.afterLocations),
        }) : '',
      }),
    })),
    ...checks.downstream.map(item => ({
      status: 'checked',
      label: t('collab:editChecks.downstream', { id: item.outputId }),
      detail: t('collab:editChecks.downstreamDetail', {
        primers: item.primerChecks.map(check => `${check.name}=${checkStatusLabel(check.status)}`).join(', ') || t('collab:editChecks.noDirectPrimers') }),
    })),
  ];
}

// Core ranges are half-open; presentation uses human inclusive base numbers only.
export function overlapPairLabel(pair: OverlapPair) {
  return t('collab:analysisLabels.leftPrefix') + fragmentLabel(pair.left) + t('collab:analysisLabels.rightPrefix') + fragmentLabel(pair.right) + t('collab:shared.semicolon') + pair.overlap.length + ' bp' + t('collab:shared.colon') + pair.overlap.sequence + t('collab:analysisLabels.coordinatesHint');
}
