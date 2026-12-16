import { createElement } from 'react';
import { cleavageEndpoint } from '@molbench/core/editor/fragmentSelection';
import { sortedIndex } from 'lodash-es';
import type { AnnotationVisibility, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { ReactElement } from 'react';
import type { Annotation, Annotations, Identifier, Location, Molecule } from '@molbench/protocol/schema';
import { locationEnvelope, sequenceDataToOve, toOve } from '@molbench/utils/coordinates';
import { contiguousSpan } from '@molbench/protocol/coordinates';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { createRowAnalysis } from '@molbench/core/editor/analysis';
import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { mergeCutsiteLabels } from '@molbench/core/editor/cutsiteDisplay';
import type { CanonicalCutsite, EnzymeRegistry, RecordedMapCut } from '@molbench/core/editor/cutsites';
import type { Orf } from '@molbench/core/editor/orfs';
import { annotationColor } from '@molbench/core/editor/annotationColor';
import { isAnnotationVisible } from '@molbench/core/editor/rowLayout';
import { projectRowDisplay } from '@molbench/core/editor/display';
import type { Analysis, AnnotationLengthFilter, PrimerPaint, PrimerPaints, MapHighlight, SourceColorRun } from '@molbench/core/editor/types';
import { t } from '@molbench/i18n';
import { CircularDrawing, mapPrimerAnnotations } from '@molbench/ove/drawing';
import type { CircularDrawScene, DrawingRange } from '@molbench/ove/drawing';
import { primerPaintToOve } from '../../components/primers/primerBindingProjection.ts';


export interface MapCamera { readonly zoom?: number; readonly rotation?: number }
export interface MapSelectionOverlay {
  readonly selection: ViewSelection; readonly color: string; readonly className?: string; readonly title?: string;
}

export interface MapDisplay extends Readonly<Record<string, unknown>> {
  readonly preferredEnzymes?: readonly string[];
  readonly annotationVisibility?: AnnotationVisibility;
  readonly annotationLabelVisibility?: Readonly<Record<string, boolean>>;
  readonly overviewLabels?: boolean;
  readonly labelSize?: number;
  readonly labelLineIntensity?: number;
  readonly uppercaseSequenceMapFont?: string;
  readonly showCicularViewInternalLabels?: boolean;
  readonly restrictionEnzymes?: { readonly enzymeDisplayFilter?: EnzymeDisplayFilter };
  readonly minimumOrfSize?: number;
  readonly useAdditionalOrfStartCodons?: boolean;
  readonly frameTranslations?: Readonly<Record<string, boolean>>;
  readonly featureLengthsToHide?: AnnotationLengthFilter;
  readonly primerLengthsToHide?: AnnotationLengthFilter;
  readonly partLengthsToHide?: AnnotationLengthFilter;
}

export type PrimerMapProjection = Readonly<PrimerPaint>;
export type PrimerMapProjections = PrimerPaints;

export interface AnnotationRef {
  readonly sequenceId: Identifier;
  readonly collection: string;
  readonly id: Identifier;
}

export interface MapHit {
  readonly drawingId: string;
  readonly ref: AnnotationRef;
  readonly annotation: Readonly<Annotation>;
  readonly selection: ViewSelection | null;
  readonly label: string;
  readonly cutsite?: CanonicalCutsite;
  readonly recordedCut?: RecordedMapCut;
}

export interface DrawScene {
  readonly paint: ReactElement;
  readonly hitIndex: ReadonlyMap<string, MapHit>;
  readonly cutsiteAt: (position: number, enzyme?: string) => { readonly hit: MapHit; readonly distance: number } | null;
}

const collections = ['features', 'primers', 'parts', 'orfs', 'cutsites', 'warnings', 'assemblyPieces', 'lineageAnnotations'] as const;
const list = (annotations: Annotations | null | undefined): Annotation[] => Object.values(annotations ?? {});

export interface CircularMapAnalysis {
  readonly features: readonly Annotation[];
  readonly parts: readonly Annotation[];
  readonly primers: Analysis['primers'];
  readonly cutsites: readonly CanonicalCutsite[];
  readonly orfs: readonly Orf[];
}

/** Visibility projects the one fact model; it never matches DNA or translates. */
export function projectMapAnalysis(facts: Analysis, enzymeFilter: EnzymeDisplayFilter | undefined, rowDisplay: Parameters<typeof isAnnotationVisible>[2], catalog: EnzymeRegistry,
  groups: Readonly<Record<string, readonly string[]>>): CircularMapAnalysis {
  const source = facts.content;
  const context = { length: source.length, circular: source.circular };
  const names = new Set(selectEnzymeNames(catalog, cutsiteCounts(facts.cutsites), enzymeFilter ?? defaultEnzymeDisplayFilter, groups));
  return {
    features: source.features.filter(annotation => isAnnotationVisible(annotation, 'features', rowDisplay, context)),
    parts: source.parts.filter(annotation => isAnnotationVisible(annotation, 'parts', rowDisplay, context)),
    primers: facts.primers.filter(item => !item.paint.hidden && isAnnotationVisible(item.annotation, 'primers', rowDisplay, context)),
    cutsites: facts.cutsites.filter(site => names.has(site.enzyme.name.toLowerCase())),
    orfs: facts.orfs,
  };
}

/** Standalone maps use the same core producer; Main and print can supply its frozen facts. */
export function createCircularMapAnalysis() {
  const content = createEffectiveContent(), analyze = createRowAnalysis();
  return (molecule: SequencedMolecule, display: MapDisplay, catalog: EnzymeRegistry,
    groups: Readonly<Record<string, readonly string[]>>, projections?: PrimerMapProjections): CircularMapAnalysis => {
    const source = content(molecule), facts = analyze(source, undefined, projections, {
      catalog: molecule.isProtein || molecule.isOligo || molecule.noSequence ? undefined : catalog,
      orfs: { minimumSize: display.minimumOrfSize ?? 300, additionalStartCodons: !!display.useAdditionalOrfStartCodons },
    });
    return projectMapAnalysis(facts, display.restrictionEnzymes?.enzymeDisplayFilter, projectRowDisplay(display), catalog, groups);
  };
}

export interface CircularMapInput {
  readonly molecule: Readonly<Molecule>;
  readonly analysis?: CircularMapAnalysis;
  readonly sequenceId: Identifier;
  readonly width: number;
  readonly height: number;
  readonly display?: MapDisplay;
  readonly camera?: MapCamera;
  readonly selection?: ViewSelection | null;
  readonly hoveredId?: string | null;
  readonly compactLabelList?: CircularDrawScene['compactLabelList'];
  readonly selectedIds?: Readonly<Record<string, unknown>>;
  readonly fitToContent?: boolean;
  readonly hideName?: boolean;
  readonly highlights?: readonly MapHighlight[];
  readonly sourceColors?: readonly SourceColorRun[];
  readonly selectionOverlays?: readonly MapSelectionOverlay[];
  readonly recordedCutsites?: readonly RecordedMapCut[];
}

/** Canonical data enters here once. No drawing callback can mutate it. */
function prepareCircularData(input: Pick<CircularMapInput, 'molecule' | 'analysis' | 'sequenceId' | 'display' | 'recordedCutsites'>) {
  const { molecule, analysis, sequenceId } = input;
  const display = input.display ?? {};
  const length = moleculeLength(molecule);
  const context = { length, circular: !!molecule.circular };
  const source: Molecule = { ...molecule,
    ...(analysis && { features: [...analysis.features], parts: [...analysis.parts], primers: analysis.primers.map(item => item.annotation),
      cutsites: [], orfs: analysis.orfs.map(orf => ({ ...orf.annotation, frame: orf.frame, internalStartCodonIndices: [...orf.internalStarts] })) }),
  };
  const native = sequenceDataToOve(source);
  const paints: PrimerPaints = Object.fromEntries(analysis?.primers.map(item => [String(item.annotation.id), item.paint]) ?? []);
  const primerPaint = primerPaintToOve(paints, { sequence: molecule.sequence ?? '', circular: !!molecule.circular });
  const hitIndex = new Map<string, MapHit>(), cutsiteNames = new Map<MapHit, readonly string[]>();
  const projected: typeof native = { ...native, primers: mapPrimerAnnotations(native.primers, primerPaint, context) };
  const selectionFor = (location: Location | null | undefined, contiguous = false): ViewSelection | null => {
    if (!location) return null;
    const boundary = location.parts.length === 1 ? location.parts[0].boundary : null;
    if (boundary) return { sequenceId, boundary, location: null };
    const span = contiguous ? contiguousSpan(location, context) : locationEnvelope(location, context);
    return span ? { sequenceId, location: { operator: 'join', parts: [{ span, strand: 0 }] }, boundary: null } : null;
  };
  for (const collection of collections) {
    if (collection === 'cutsites' && (analysis || input.recordedCutsites !== undefined)) continue;
    const originals = new Map(list(source[collection]).map(annotation => [String(annotation.id), annotation]));
    projected[collection] = Object.values(projected[collection] ?? {}).map((glyph, index) => {
      const id = glyph.id ?? index, annotation = originals.get(String(id)) ?? list(source[collection])[index];
      const drawingId = collection + ':' + id;
      const paint = collection === 'primers' ? paints[String(id)] : undefined;
      const location = paint?.status === 'ready' ? paint.templateLocation : annotation.location;
      hitIndex.set(drawingId, { drawingId, ref: { sequenceId, collection, id }, annotation,
        selection: selectionFor(location, collection === 'primers'), label: String(annotation.name ?? glyph.name ?? t('ove:unlabeled')) });
      const unknownDirection = annotation.location?.parts.every(part => !part.strand);
      // The circular drawing paints one fallback for every uncoloured annotation; rows and tables derive it from the type.
      return { ...glyph, drawingId, color: annotation.color ?? annotationColor(annotation), ...(unknownDirection && collection !== 'cutsites' && { arrowheadType: 'NONE' }) };
    });
  }
  if (analysis && input.recordedCutsites === undefined) projected.cutsites = mergeCutsiteLabels(analysis.cutsites, display.preferredEnzymes).map(({site, members}) => {
    const { annotation, enzyme, numberOfSites } = site;
    const id = annotation.id, drawingId = 'cutsites:' + id;
    const span = annotation.location.parts[0].span, recognition = site.recognition.parts[0].span;
    const hit: MapHit = { drawingId, ref: { sequenceId, collection: 'cutsites', id }, annotation, cutsite: site,
      selection: selectionFor(site.recognition), get label() {
        return site.top ? t('ove:mapCutsiteLabel', { name: annotation.name, position: site.top.position })
          : annotation.name + ' · ' + t('ove:recognitionInterval', { start: recognition.start + 1, end: (recognition.end - 1) % length + 1 });
      } };
    // Each original identity still resolves to the one painted label and its shared geometry.
    for (const member of members) hitIndex.set('cutsites:' + member.annotation.id, hit);
    cutsiteNames.set(hit, members.map(member => member.enzyme.name));
    return { ...toOve(span, context), id, drawingId, name: annotation.name, forward: annotation.location.parts[0].strand === 1,
      recognitionSiteRange: toOve(recognition, context), topSnipPosition: site.top?.position ?? null, bottomSnipPosition: site.bottom?.position ?? null,
      upstreamTopSnip: site.upstreamTop?.position ?? null, upstreamBottomSnip: site.upstreamBottom?.position ?? null,
      topSnipBeforeBottom: site.topBeforeBottom, upstreamTopBeforeBottom: site.upstreamTopBeforeBottom,
      overhangBps: site.overhang, overhangSize: site.overhangSize, numberOfSites, annotationType: 'cutsite', annotationTypePlural: 'cutsites',
      labelColor: site.color, labelClassname: enzyme.cutKnown === false ? 'recognitionSite' : numberOfSites === 1 ? 'singleCutter' : numberOfSites === 2 ? 'doubleCutter' : 'multiCutter',
      restrictionEnzyme: enzyme.cutKnown === false ? enzyme : { ...enzyme, color: site.color } };
  });
  if (input.recordedCutsites !== undefined) projected.cutsites = input.recordedCutsites.flatMap((cut, index) => {
    if (!length) return [];
    const id = cut.id ?? 'recorded-' + index, drawingId = 'cutsites:' + id;
    const top = cut.boundary.position, bottom = cut.crickBoundary?.position;
    const crick = bottom !== undefined && bottom >= 0 && bottom <= length ? bottom : top;
    const annotation: Annotation = { id, name: cut.label ?? '', location: { operator: 'join', parts: [{ boundary: cut.boundary, strand: 0 }] } };
    hitIndex.set(drawingId, { drawingId, ref: { sequenceId, collection: 'cutsites', id }, annotation,
      selection: { sequenceId, boundary: cut.boundary, location: null }, get label() { return t('ove:mapCutsiteLabel', { name: cut.label ?? t('ove:unlabeled'), position: cut.boundary.position }); }, recordedCut: cut });
    // A point has no recognition bases. This carrier exists only in the glyph DTO.
    const carrier = Math.min(top, length - 1);
    return [{ id, drawingId, name: cut.label ?? '', start: carrier, end: carrier,
      labelColor: cut.color ?? '#DBEAFE', topSnipPosition: top, bottomSnipPosition: crick,
      topSnipBeforeBottom: top <= crick, restrictionEnzyme: { id, name: cut.label ?? '', color: cut.color ?? '#475569' } }];
  });
  const sequence = display.uppercaseSequenceMapFont === 'uppercase' ? native.sequence.toUpperCase()
    : display.uppercaseSequenceMapFont === 'lowercase' ? native.sequence.toLowerCase() : native.sequence;
  for(const hit of new Set(hitIndex.values())){
    const cleavage=hit.cutsite?cleavageEndpoint(hit.cutsite,true):null;
    if(!cleavage)continue;
    const upstream:MapHit={...hit,drawingId:hit.drawingId+':upstream',selection:{sequenceId,location:null,boundary:cleavage.top,cleavage}};
    hitIndex.set(upstream.drawingId,upstream);cutsiteNames.set(upstream,cutsiteNames.get(hit)??[]);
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
  const cutsiteAt: DrawScene['cutsiteAt'] = (position, enzyme) => {
    const entries = enzyme === undefined ? all : groups.get(enzyme);
    if (!entries?.points.length) return null;
    const index = sortedIndex(entries.positions, position);
    const candidates = [...entries.points.slice(Math.max(0, index - 1), index + 1), ...entries.points.slice(0, 1), ...entries.points.slice(-1)];
    let closest: ReturnType<DrawScene['cutsiteAt']> = null;
    for (const point of candidates) {
      const difference = Math.abs(point.position - position), distance = Math.min(difference, length - difference);
      if (!closest || distance < closest.distance) closest = { hit: point.hit, distance };
    }
    return closest;
  };
  return { sequenceData: { ...projected, sequence }, hitIndex, context, cutsiteAt };
}

/** One projection cache per actual map; overlays never rebuild glyph data. */
export function createCircularDrawingAdapter() {
  let cached: ReturnType<typeof prepareCircularData> | undefined;
  let previousMolecule: Readonly<Molecule> | undefined;
  let previousAnalysis: CircularMapAnalysis | undefined;
  let previousCase: string | undefined;
  let previousPreferredEnzymes: readonly string[] | undefined;
  let previousRecorded: readonly RecordedMapCut[] | undefined;
  let previousSequenceId: Identifier | undefined;
  let previousVisibility: MapDisplay['annotationVisibility'];
  let previousLabels: MapDisplay['annotationLabelVisibility'];
  let visibility: AnnotationVisibility = { axis: true, features: true, primers: true, parts: true };
  let labels: Readonly<Record<string, boolean>> = { features: true, primers: true, parts: true, cutsites: true };
  let previousHighlights: CircularMapInput['highlights'];
  let previousHighlightContext: ReturnType<typeof prepareCircularData>['context'] | undefined;
  let highlightLayers: DrawingRange[] = [];
  let previousSelectedIndex: ReadonlyMap<string, MapHit> | undefined;
  let previousSelectedKeys: readonly string[] = [];
  let selectedIds: Readonly<Record<string, boolean>> = {};
  let overlay: CircularDrawScene['overlay'] = { selectedIds };
  return (input: CircularMapInput): DrawScene => {
    const display = input.display ?? {};
    const { selection, width, height, fitToContent, hideName } = input;
    if (!cached || input.molecule !== previousMolecule || input.analysis !== previousAnalysis ||
      display.preferredEnzymes !== previousPreferredEnzymes || display.uppercaseSequenceMapFont !== previousCase || input.recordedCutsites !== previousRecorded || input.sequenceId !== previousSequenceId) {
      cached = prepareCircularData(input);
      previousPreferredEnzymes = display.preferredEnzymes;
      previousMolecule = input.molecule; previousAnalysis = input.analysis; previousCase = display.uppercaseSequenceMapFont;
      previousRecorded = input.recordedCutsites; previousSequenceId = input.sequenceId;
    }
    const { context, hitIndex } = cached;
    if (display.annotationVisibility !== previousVisibility) {
      previousVisibility = display.annotationVisibility;
      visibility = { axis: true, features: true, primers: true, parts: true, ...display.annotationVisibility };
    }
    if (display.annotationLabelVisibility !== previousLabels) {
      previousLabels = display.annotationLabelVisibility;
      labels = { features: true, primers: true, parts: true, cutsites: true, ...display.annotationLabelVisibility };
    }
    const selectedKeys = Object.keys(input.selectedIds ?? {}).filter(key => input.selectedIds?.[key]);
    if (previousSelectedIndex !== hitIndex || selectedKeys.length !== previousSelectedKeys.length || selectedKeys.some(key => !previousSelectedKeys.includes(key))) {
      selectedIds = selectedKeys.length ? Object.fromEntries([...hitIndex].filter(([key, hit]) => input.selectedIds?.[key] || input.selectedIds?.[key.slice(key.indexOf(':') + 1)]).map(([, hit]) => [hit.drawingId, true])) : {};
      previousSelectedKeys = selectedKeys; previousSelectedIndex = hitIndex;
    }
    const hoveredId = input.hoveredId ? hitIndex.get(input.hoveredId)?.drawingId ?? input.hoveredId : input.hoveredId;
    if (overlay?.hoveredId !== hoveredId || overlay.selectedIds !== selectedIds) overlay = { hoveredId, selectedIds };
    if (input.highlights !== previousHighlights || context !== previousHighlightContext) {
      previousHighlights = input.highlights;
      previousHighlightContext = context;
      highlightLayers = (input.highlights ?? []).map(highlight => ({ ...toOve(highlight.span, context),
        color: highlight.color, hideCarets: true, highlightSpan: highlight.span, style: { opacity: 0.22, pointerEvents: 'none' } }));
    }
    const ranges: DrawingRange[] = selection?.fragment ? [] : selection?.location?.parts.flatMap(part => part.span ? [toOve(part.span, context)] : []) ?? [];
    if (selection?.activeEnd === 'start' && ranges[0]) ranges[0] = { ...ranges[0], cursorAtEnd: false };
    const actorLayers: DrawingRange[] = (input.selectionOverlays ?? []).flatMap(overlay => {
      if (overlay.selection.sequenceId !== input.sequenceId || overlay.selection.fragment) return [];
      const style = { color: overlay.color, className: overlay.className, customTitle: overlay.title,
        hideCarets: true, style: { pointerEvents: 'none' as const } };
      return overlay.selection.boundary
        ? [{ start: -1, end: -1, caretPosition: overlay.selection.boundary.position, ...style }]
        : overlay.selection.location?.parts.flatMap(part => part.span ? [{ ...toOve(part.span, context), ...style }] : []) ?? [];
    });
    const scene: CircularDrawScene = {
      sequenceData: cached.sequenceData, width, height, fitToContent, hideName,
      zoomLevel: input.camera?.zoom ?? 1, rotationRadians: input.camera?.rotation ?? 0,
      overlay,
      selectionLayer: ranges[0] ?? { start: -1, end: -1 }, additionalSelectionLayers: [...highlightLayers, ...ranges.slice(1), ...actorLayers],
      caretPosition: selection?.boundary?.position ?? -1,
      annotationVisibility: visibility, annotationLabelVisibility: labels,
      compactLabelList: input.compactLabelList,
      overviewLabels: display.overviewLabels, labelSize: display.labelSize, labelLineIntensity: display.labelLineIntensity,
      showCicularViewInternalLabels: display.showCicularViewInternalLabels,
      sourceColors: input.sourceColors,
    };
    return { paint: createElement(CircularDrawing, { scene }), hitIndex, cutsiteAt: cached.cutsiteAt };
  };
}
