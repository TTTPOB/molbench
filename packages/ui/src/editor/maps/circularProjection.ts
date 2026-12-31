import { sortedIndex } from 'lodash-es';
import { annotationTarget, hitSelection, type EditorAnnotationTarget } from '../annotationHit';
import { cleavageEndpoint } from '@molbench/core/editor/fragmentSelection';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { Annotation, Identifier, Molecule } from '@molbench/protocol/schema';
import { annotationPath, locationEnvelope } from '@molbench/utils/coordinates';
import { toDisplay, validateLocation } from '@molbench/protocol/coordinates';
import { currentPrimerCandidate, resolvePrimerSelection } from '@molbench/utils/primerSelection';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { recordedMapSites, type CanonicalCutsite, type RecordedMapCut } from '@molbench/core/editor/cutsites';
import { mergeCutsiteLabels } from '@molbench/core/editor/cutsiteDisplay';
import { annotationColor } from '@molbench/core/editor/annotationColor';
import { annotations, type PrimerPaint } from '@molbench/core/editor/types';
import { getLanguage, t } from '@molbench/i18n';
import type { PaintAnnotation } from './circular/annotationLayout.ts';
import type { CircularMapAnalysis, MapDisplay } from './mapAnalysis.ts';

export interface MapHit extends EditorAnnotationTarget {
  readonly drawingId: string;
  readonly selectionError?: string;
  readonly selection: ViewSelection | null;
  readonly label: string;
  readonly cutsite?: CanonicalCutsite;
  readonly recordedCut?: RecordedMapCut;
}

function circularHitLabel(hit: MapHit, lng = getLanguage()) {
  const { annotation, cutsite, recordedCut, molecule } = hit;
  if (recordedCut) return t('ove:mapCutsiteLabel', {
    name: recordedCut.label ?? t('ove:unlabeled', { lng }), position: recordedCut.boundary.position, lng,
  });
  const name = annotation.name ?? t('ove:unlabeled', { lng });
  if (!cutsite) return name;
  if (cutsite.top) return t('ove:mapCutsiteLabel', { name, position: cutsite.top.position, lng });
  const range = toDisplay(cutsite.recognition.parts[0].span, { length: moleculeLength(molecule), circular: !!molecule.circular });
  return name + ' · ' + t('ove:recognitionInterval', { ...range, lng });
}

export function circularGroupLabel(hit: MapHit, molecule: Readonly<Molecule>, language = getLanguage()) {
  const name = circularHitLabel(hit, language);
  // A multipart annotation may have a single selection envelope. Cut labels already include their position.
  if (hit.cutsite || hit.recordedCut || hit.annotation.location?.parts.length !== 1) return name;
  const parts = hit.selection?.location?.parts;
  const range = hit.selection?.boundary ?? (parts?.length === 1 ? parts[0].span : undefined);
  if (!range) return name;
  const coordinate = toDisplay(range, { length: moleculeLength(molecule), circular: !!molecule.circular });
  const position = coordinate.position === undefined ? `${coordinate.start}–${coordinate.end}` : String(coordinate.position);
  return t('ove:annotationGroup.positionedLabel', { name, position, lng: language });
}

export interface ProjectionInput {
  readonly language?: string;
  readonly molecule: Readonly<Molecule>;
  readonly analysis?: CircularMapAnalysis;
  readonly sequenceId: Identifier;
  readonly display?: MapDisplay;
  readonly recordedCutsites?: readonly RecordedMapCut[];
}

type CutsiteAt = (position: number, enzyme?: string) => { readonly hit: MapHit; readonly distance: number } | null;

/** Project only drawable data. Keep the authored object and its actual selection together in the hit index. */
export function projectCircularMap(input: ProjectionInput) {
  const { molecule, analysis, sequenceId, language, display = {} } = input;
  const length = moleculeLength(molecule);
  const context = { length, circular: !!molecule.circular };
  const hitIndex = new Map<string, MapHit>(), cutsiteNames = new Map<MapHit, readonly string[]>();
  const project = (collection: string, annotation: Annotation, index: number, paint?: PrimerPaint, frame?: number): PaintAnnotation[] => {
    if (annotation.molbench_hidden || paint?.hidden) return [];
    const original = validateLocation(annotation.location, context);
    if (!original.parts.length || original.parts.some(part => !part.span || part.span.start === part.span.end)) return [];
    const { location, overlapsSelf } = annotationPath(original, context);
    const id = annotation.id ?? index, drawingId = collection + ':' + id;
    const target = annotationTarget(input, collection, annotation, paint?.status === 'ready' ? paint.templateLocation : original, undefined, id);
    const selection = hitSelection(target, paint);
    const primer = collection === 'primers';
    const footprint = primer ? selection?.location?.parts[0]?.span : undefined;
    const span = footprint ?? locationEnvelope(location, context);
    if (!span) return [];
    hitIndex.set(drawingId, { ...target, drawingId, selection,
      get selectionError() {
        if (!primer || selection) return undefined;
        return resolvePrimerSelection(annotation, paint, context).message ?? undefined;
      },
      get label() { return circularHitLabel(this, language); } });
    const { parts } = location;
    const reverse = parts.every(part => part.strand === -1);
    const locations = !footprint && parts.length > 1 ? (reverse ? parts.slice().reverse() : parts)
      .flatMap(part => part.span ? [{ ...part.span, color: part.color }] : []) : undefined;
    const candidate = !paint && primer ? currentPrimerCandidate(annotation) : undefined;
    const evidence = paint?.status === 'ready' ? paint : candidate?.renderable ? candidate : undefined;
    const columns = paint?.status === 'ready' ? paint.columns : candidate?.renderable ? candidate.duplex?.columns : undefined;
    return [{ id, drawingId, name: annotation.name, type: annotation.type, annotationTypePlural: annotation.annotationTypePlural,
      span, locations, overlapsSelf, recognitionSiteRange: collection === 'cutsites' ? span : undefined, forward: footprint ? (evidence?.strand ?? parts[0].strand) !== -1 : parts.every(part => part.strand === 1),
      color: annotation.color ?? annotationColor(annotation), labelColor: annotation.labelColor,
      frame: frame ?? (typeof annotation.frame === 'number' ? annotation.frame : undefined),
      arrowheadType: parts.every(part => !part.strand) && collection !== 'cutsites' ? 'NONE'
        : typeof annotation.arrowheadType === 'string' ? annotation.arrowheadType : undefined,
      message: typeof annotation.message === 'string' ? annotation.message : undefined,
      primerQuery: annotation.primerQuery === true,
      mapPrimerAmbiguous: columns?.some(column => column.state === 'ambiguous' || column.template_base?.toUpperCase() === 'N') }];
  };
  const simple = (key: 'features' | 'parts' | 'warnings' | 'assemblyPieces' | 'lineageAnnotations' | 'cutsites' | 'primers' | 'orfs',
    source: readonly Annotation[] = annotations(molecule[key])) => source.flatMap((annotation, index) => project(key, annotation, index));
  const projected = {
    features: simple('features', analysis?.features), parts: simple('parts', analysis?.parts),
    warnings: simple('warnings'), assemblyPieces: simple('assemblyPieces'), lineageAnnotations: simple('lineageAnnotations'),
    primers: analysis ? analysis.primers.flatMap(({ annotation, paint }, index) => project('primers', annotation, index, paint)) : simple('primers'),
    orfs: analysis ? analysis.orfs.flatMap(({ annotation, frame }, index) => project('orfs', annotation, index, undefined, frame)) : simple('orfs'),
    cutsites: analysis || input.recordedCutsites ? [] : simple('cutsites'),
  };
  if (analysis && input.recordedCutsites === undefined) projected.cutsites = mergeCutsiteLabels(analysis.cutsites, display.preferredEnzymes).map(({site, members}) => {
    const { annotation, enzyme } = site;
    const id = annotation.id, drawingId = 'cutsites:' + id;
    const span = annotation.location.parts[0].span, recognition = site.recognition.parts[0].span;
    const target = annotationTarget(input, 'cutsites', annotation, site.recognition);
    const hit: MapHit = { ...target, drawingId, cutsite: site,
      selection: hitSelection(target), get label() { return circularHitLabel(this, language); } };
    // Each original identity still resolves to the one painted label and its shared geometry.
    for (const member of members) hitIndex.set('cutsites:' + member.annotation.id, hit);
    cutsiteNames.set(hit, members.map(member => member.enzyme.name));
    return { span, id, drawingId, name: annotation.name, forward: annotation.location.parts[0].strand === 1,
      recognitionSiteRange: recognition, top: site.top, bottom: site.bottom, upstreamTop: site.upstreamTop, upstreamBottom: site.upstreamBottom,
      topBeforeBottom: site.topBeforeBottom, upstreamTopBeforeBottom: site.upstreamTopBeforeBottom,
      annotationTypePlural: 'cutsites', labelColor: site.color, enzyme: enzyme.name };
  });
  if (input.recordedCutsites && length) projected.cutsites = recordedMapSites(input.recordedCutsites, length).map(({ recorded, annotation, top, bottom }) => {
    const { id, name } = annotation, drawingId = 'cutsites:' + id;
    hitIndex.set(drawingId, { ...annotationTarget(input, 'cutsites', annotation), drawingId,
      selection: { sequenceId, boundary: top, location: null }, recordedCut: recorded,
      get label() { return circularHitLabel(this, language); } });
    return { id, drawingId, name, boundary: top, bottom: bottom ?? top, labelColor: annotation.color,
      topBeforeBottom: top.position <= (bottom ?? top).position, enzyme: name };
  });
  const bases = molecule.sequence ?? '';
  const sequence = display.uppercaseSequenceMapFont === 'uppercase' ? bases.toUpperCase()
    : display.uppercaseSequenceMapFont === 'lowercase' ? bases.toLowerCase() : bases;
  for (const hit of new Set(hitIndex.values())) {
    const cleavage = hit.cutsite ? cleavageEndpoint(hit.cutsite, true) : null;
    if (!cleavage) continue;
    const upstream: MapHit = { ...hit, drawingId: hit.drawingId + ':upstream', get label() { return hit.label; },
      selection: { sequenceId, location: null, boundary: cleavage.top, cleavage } };
    hitIndex.set(upstream.drawingId, upstream);
    cutsiteNames.set(upstream, cutsiteNames.get(hit) ?? []);
  }
  const points: { position: number; hit: MapHit }[] = [];
  for (const hit of new Set(hitIndex.values())) {
    if (hit.ref.collection !== 'cutsites') continue;
    const position = hit.selection?.cleavage?.top.position ?? (hit.cutsite ? hit.cutsite.top?.position ?? hit.cutsite.recognition.parts[0].span.start
      : hit.recordedCut?.boundary.position ?? hit.selection?.boundary?.position ?? hit.selection?.location?.parts[0]?.span?.start);
    if (position !== undefined && length) points.push({ position: (position % length + length) % length, hit });
  }
  points.sort((a, b) => a.position - b.position);
  const grouped = new Map<string, typeof points>();
  for (const point of points) {
    const name = point.hit.cutsite?.enzyme.name ?? point.hit.recordedCut?.label ?? String(point.hit.annotation.name ?? '');
    for (const alias of cutsiteNames.get(point.hit) ?? [name]) {
      const group = grouped.get(alias);
      if (group) group.push(point); else grouped.set(alias, [point]);
    }
  }
  const indexOf = (values: typeof points) => ({ points: values, positions: values.map(point => point.position) });
  const all = indexOf(points), groups = new Map([...grouped].map(([name, values]) => [name, indexOf(values)]));
  const cutsiteAt: CutsiteAt = (position, enzyme) => {
    const entries = enzyme === undefined ? all : groups.get(enzyme);
    if (!entries?.points.length) return null;
    const index = sortedIndex(entries.positions, position);
    const candidates = [...entries.points.slice(Math.max(0, index - 1), index + 1), ...entries.points.slice(0, 1), ...entries.points.slice(-1)];
    let closest: ReturnType<CutsiteAt> = null;
    for (const point of candidates) {
      const difference = Math.abs(point.position - position), distance = Math.min(difference, length - difference);
      if (!closest || distance < closest.distance) closest = { hit: point.hit, distance };
    }
    return closest;
  };
  const sequenceData = { ...projected, sequence, name: molecule.name, noSequence: molecule.noSequence, size: length, isProtein: molecule.isProtein };
  return { sequenceData, hitIndex, cutsiteAt };
}
