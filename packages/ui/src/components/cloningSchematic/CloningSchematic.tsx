import { useTranslation } from '@molbench/i18n';
import { isEqual } from 'lodash-es';
import { recordedStepMapUsage } from '@molbench/core/document/projectGraph';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';
import React from 'react';
import { useWorkbenchView } from '../WorkbenchViewContext';
import { useSelector } from 'react-redux';
import { sourceDisplayName } from '../sources/sourceDisplayName';
import MiniSequenceMap from './MiniSequenceMap';
import { cloningSchematicModel, type CloningSchematicModel } from './cloningSchematicModel';
import type { Source, Primer } from '@molbench/protocol/schema';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { recordedSpanToDisplay, spanCrossesOrigin } from './schematicSpan';
import { colored, productHighlightRanges, rangesOf } from './schematicHighlight';
import './CloningSchematic.css';
import SchematicConnections from './SchematicConnections';

type Translate = ReturnType<typeof useTranslation>['t'];
type SchematicInput = CloningSchematicModel['inputs'][number];
type CutEnd = NonNullable<SchematicInput['cutEnds']>[number];
interface CloningSchematicProps {
  sourceId: CloningSchematicModel['product']['sequenceId'];
  className?: string;
  detailsContext?: boolean;
  inputAction?: (sequenceId: SchematicInput['sequenceId']) => ((target: HTMLElement) => void) | undefined;
}
const noPrimers: Primer[] = [];
const noSources: Source[] = [];

const statusKeys: Record<string, string> = {
  sealed: 'endSealed',
  nicked: 'endNicked',
  unsealed: 'endUnsealed',
  unknown: 'endUnknown',
};

function useSchematicModel(sourceId: CloningSchematicModel['product']['sequenceId']) {
  const confirmed = useSelector((state: { cloning: ProjectSnapshotData }) => state.cloning);
  const { getConfirmedSequenceData, getMaterialDisplayName } = useWorkbenchView();
  const primers = useSelector((state: { cloning: ProjectSnapshotData }) => state.cloning.primers || noPrimers, isEqual);
  const nameOf = React.useCallback((id: SchematicInput['sequenceId']) => {
    if (id === null || id === undefined) return '';
    const primer = primers.find(item => item && item.id === id);
    if (primer && primer.name) return primer.name;
    return getMaterialDisplayName(id) || '';
  }, [primers, getMaterialDisplayName]);
  return React.useMemo(() => cloningSchematicModel({ source: (confirmed.sources || noSources).find(item => item.id === sourceId) || null, readMolecule: getConfirmedSequenceData, primers, nameOf }),
    [sourceId, confirmed, primers, nameOf, getConfirmedSequenceData]);
}

// OVE keeps room for a map's outside labels inside the same canvas, so the drawn
// circle only takes part of its container. That circle is a fixed size in the view's
// own units and the label room depends on the material, so the container width is what
// sets the drawn diameter: these are the widths that keep the measured circle at about
// 200 px for a product, 160 px or more for one or two inputs and 130 px or more for
// more of them. A row that no longer fits moves below instead of shrinking its circles.
const circularSizes = { product: 560, input: (count: number) => (count <= 2 ? 380 : 280) };
const linearBranchWidth = 300;

// The direct inputs are laid out in bus rows: an input never squeezes its own ring
// below the readable size, so a row that would not fit moves below the previous one
// and the bus continues on the left.

// Recorded cut sites sit on the map whose coordinates record them, one marker per cut
// end and labelled with that end's enzyme. The recorded span is the bases the step
// takes, which is a different fact from where the cut is, so it is never a marker.
function inputMarkers(input: SchematicInput) {
  return (input && Array.isArray(input.cutEnds) ? input.cutEnds : [])
    .filter(end => Number.isInteger(end.boundary?.position))
    .map(end => ({ boundary: end.boundary, crickBoundary: end.crickBoundary, label: end.enzyme || '' }));
}

function cutEndText(t: Translate, end: CutEnd | null | undefined) {
  if (!end) return '';
  if (end.enzyme && Number.isInteger(end.boundary?.position)) {
    return t('ui:cloningSchematic.cutEnd', { enzyme: end.enzyme, position: end.boundary?.position });
  }
  if (Number.isInteger(end.boundary?.position)) return t('ui:cloningSchematic.cutAtPosition', { position: end.boundary?.position });
  return end.enzyme || '';
}

// The method block keeps only what describes the operation itself: the method, its
// recorded parameters and the joins between inputs. Per-input facts live beside the
// input's own branch, so the same sentence is not stated twice.
function useMethodLines(t: Translate, model: CloningSchematicModel | null) {
  return React.useMemo(() => {
    const lines: { key: string; text: string; detail?: string }[] = [];
    if (!model) return lines;
    const inputs = model.inputs || [];
    if (model.kind === 'pcr' && model.pcr) {
      const { amplified, primers } = model.pcr;
      lines.push({
        key: 'pcr',
        text: amplified
          ? t('ui:cloningSchematic.operationPcr', {
            range: t('ui:cloningSchematic.rangeText', recordedSpanToDisplay(amplified.span, { length: amplified.templateLength, circular: !!model.pcr.template.circular })),
            forward: primers[0].name, reverse: primers[1].name,
          })
          : t('ui:cloningSchematic.operationPcrNoRange', { forward: primers[0].name, reverse: primers[1].name }),
      });
      if (amplified) {
        lines.push({
          key: 'amplified',
          text: t('ui:cloningSchematic.amplifiedRegion', { length: amplified.length })
            + (spanCrossesOrigin(amplified.span, amplified.templateLength) ? ' · ' + t('ui:cloningSchematic.wrapsOrigin') : ''),
        });
      }
      return lines;
    }
    if (model.kind === 'anneal' && model.duplex) {
      const { duplex } = model;
      lines.push({ key: 'anneal', text: t('ui:cloningSchematic.operationAnneal') });
      [duplex.top, duplex.bottom].forEach((oligo, index) => {
        if (oligo && oligo.name) {
          lines.push({
            key: 'oligo-' + index,
            text: oligo.name + (oligo.length === null ? '' : ' · ' + t('ui:cloningSchematic.lengthBp', { length: oligo.length })),
          });
        }
      });
      lines.push({ key: 'paired', text: t('ui:cloningSchematic.pairedRegion', { length: duplex.pairedLength }) });
      [duplex.leftOverhang, duplex.rightOverhang].filter((value, index, all) => value > 0 && all.indexOf(value) === index)
        .forEach(length => lines.push({ key: 'overhang-' + length, text: t('ui:cloningSchematic.overhangLength', { length }) }));
      return lines;
    }
    if (model.kind === 'extension' && model.extension) {
      const filled = model.extension.filledLeft + model.extension.filledRight;
      lines.push({ key: 'extend', text: t('ui:cloningSchematic.operationExtension') });
      lines.push({
        key: 'filled',
        text: filled > 0
          ? t('ui:cloningSchematic.filledRegion', { length: filled })
          : t('ui:cloningSchematic.noFilledRegion'),
      });
      return lines;
    }
    if (model.restriction) {
      lines.push({
        key: 'digest',
        text: t('ui:cloningSchematic.operationRestriction', {
          enzymes: model.enzymes.join(', ') || t('ui:cloningSchematic.enzymeUnnamed'),
        }),
      });
      return lines;
    }
    lines.push({
      key: 'assembly',
      text: t('ui:cloningSchematic.operationAssembly', { count: inputs.length }),
    });
    if (model.enzymes.length) {
      lines.push({ key: 'enzymes', text: t('ui:cloningSchematic.enzymes', { enzymes: model.enzymes.join(', ') }) });
    }
    model.seams.forEach(seam => {
      const facts = [];
      if (seam.length !== null || seam.otherLength !== null) {
        const a = seam.length;
        const b = seam.otherLength;
        facts.push(seam.kind === 'homology'
          ? (a !== null && b !== null && a !== b
            ? t('ui:cloningSchematic.overlapMismatch', { left: a, right: b })
            : t('ui:cloningSchematic.overlap', { length: a === null ? b : a }))
          : (a !== null && b !== null && a !== b
            ? t('ui:cloningSchematic.overhangMismatch', { left: a, right: b })
            : t('ui:cloningSchematic.overhangLength', { length: a === null ? b : a })));
      }
      if (seam.junction) facts.push(t('ui:cloningSchematic.' + (statusKeys[seam.junction.status] || statusKeys.unknown)));
      if (!facts.length) return;
      lines.push({
        key: 'seam-' + seam.index,
        text: seam.leftName + ' → ' + seam.rightName + ' · ' + facts.join(' · '),
        detail: seam.sequence || undefined,
      });
    });
    return lines;
  }, [model, t]);
}

// Every direct input states what this step takes from it: the recorded span, the
// recorded ends and whether it enters reverse-complemented.
function useBranchLabels(t: Translate, model: CloningSchematicModel | null) {
  return React.useMemo(() => {
    const labels = new Map<number, string>();
    if (!model) return labels;
    (model.inputs || []).forEach(input => {
      const parts = [];
      // A digest's two recorded cuts already state the span it keeps; other steps state
      // the span as well, because a cut boundary does not say which bases are taken.
      if (!model.restriction && input.usedSpan && input.length !== null) {
        parts.push(t('ui:cloningSchematic.usedRange', {
          ...recordedSpanToDisplay(input.usedSpan, { length: input.length, circular: !!input.circular }),
        }));
        if (spanCrossesOrigin(input.usedSpan, input.length)) parts.push(t('ui:cloningSchematic.wrapsOrigin'));
      }
      // A recorded cut is a different fact from the span, so both are named here.
      const ends = (input.cutEnds || []).map(end => cutEndText(t, end)).filter(Boolean);
      if (ends.length === 2) parts.push(t('ui:cloningSchematic.cutEndPair', { left: ends[0], right: ends[1] }));
      else if (ends.length) parts.push(ends[0]);
      // The named cut ends already say the enzyme when the step records them.
      if (model.enzymes.length === 1 && !ends.length) parts.push(model.enzymes[0]);
      if (input.reverseComplemented) parts.push(t('ui:cloningSchematic.reverse'));
      labels.set(input.index, parts.join(' · '));
    });
    return labels;
  }, [model, t]);
}

// Recorded inputs flow downward into the product; each branch states its used
// region, with recorded method and junction facts beneath the material maps.
function CloningSchematic({ sourceId, className, detailsContext = false, inputAction }: CloningSchematicProps) {
  const { getConfirmedSequenceData } = useWorkbenchView();
  const model = useSchematicModel(sourceId);
  const mapUsage = useSelector((state: { cloning: ProjectSnapshotData }) => recordedStepMapUsage(state.cloning, sourceId, getConfirmedSequenceData(sourceId)?.ligation), isEqual);
  const method = useSelector((state: { cloning: ProjectSnapshotData }) => {
    const source = state.cloning.sources.find(item => item.id === sourceId);
    return sourceDisplayName(source?.type, { source, readMolecule: getConfirmedSequenceData });
  });
  return <CloningSchematicView model={model} method={method} className={className} detailsContext={detailsContext}
    inputAction={inputAction} renderMap={props => <MiniSequenceMap {...props} usage={mapUsage} />} />;
}

/** Recorded and proposed steps share the same map layout and source-coordinate captions. */
export function CloningSchematicView({ model, method, className, detailsContext = false, inputAction, renderMap }: Omit<CloningSchematicProps, 'sourceId'> & {
  model: CloningSchematicModel | null;
  method: ReturnType<typeof sourceDisplayName>;
  renderMap: (props: React.ComponentProps<typeof MiniSequenceMap>) => React.ReactNode;
}) {
  const { t } = useTranslation('ui');
  const lines = useMethodLines(t, model);
  // The step dialog owns method, input roles and conditions. Keep only unique
  // junction/fill/paired facts here; the standalone schematic still explains itself.
  const visibleLines = detailsContext ? lines.filter(line => line.key.startsWith('seam-') || ['filled', 'paired'].includes(line.key)) : lines;
  const labels = useBranchLabels(t, model);
  const figureRef = React.useRef<HTMLElement>(null);
  const productRef = React.useRef<HTMLDivElement>(null);
  const size = useSettledSize(figureRef, 'width');
  const figureWidth = size.width || 1200;
  const mapInputs = React.useMemo(() => (model?.inputs || []).filter(input => input.sequenceId != null), [model]);
  // Moving a branch to another row remounts it. Transfer focus only if the
  // branch itself still owned it when React detached the old node.
  const branchRefs = React.useMemo(() => new Map(mapInputs.map(input => {
    let branch: HTMLDivElement | null = null;
    let focused = false;
    return [input, (node: HTMLDivElement | null) => {
      if (!node) focused = branch === document.activeElement;
      else if (focused) node.focus({ preventScroll: true });
      branch = node;
    }];
  })), [mapInputs]);
  const inputRing = Math.max(40, Math.min(circularSizes.input(mapInputs.length), figureWidth - 56));
  // A product has the row to itself. Spend extra width on labels, not a taller ring.
  const productWidth = Math.min(figureWidth, circularSizes.product);
  const branchRows = React.useMemo(() => {
    const budget = Math.max(1, figureWidth - 48);
    const rows: CloningSchematicModel['inputs'][] = [];
    let row: CloningSchematicModel['inputs'] = [], used = 0;
    mapInputs.forEach(input => {
      const need = input.circular ? inputRing + 16 : linearBranchWidth;
      if (row.length && used + need > budget) { rows.push(row); row = []; used = 0; }
      row.push(input); used += need;
    });
    if (row.length) rows.push(row);
    return rows;
  }, [mapInputs, figureWidth, inputRing]);
  if (!model) return null;
  const pcr = model.kind === 'pcr' ? model.pcr : null;
  const primerIds = pcr ? pcr.primers.map(primer => primer.id) : [];
  // Showing which input contributed which part only says something when several
  // inputs contributed; with one input the whole product highlight would just sit
  // over the feature names without naming a segment.
  const productArcs = productHighlightRanges(model);
  const inputProps = (input: SchematicInput): React.HTMLAttributes<HTMLDivElement> => {
    const open = inputAction?.(input.sequenceId);
    if (!open) return {};
    return {
      role: 'group', tabIndex: 0, 'aria-label': t('ui:stepFacts.openInputDetails', { name: input.name }),
      onClick: event => {
        // Annotation controls and their portalled menus own their own clicks.
        if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)
          || event.target.closest('button, a, [role="button"]')) return;
        event.stopPropagation(); open(event.currentTarget);
      },
      onKeyDown: event => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault(); event.stopPropagation(); open(event.currentTarget);
      },
    };
  };
  return (
    <figure ref={figureRef} className={['cloning-schematic', className].filter(Boolean).join(' ')} role="group"
      aria-label={t('ui:cloningSchematic.diagramLabel', { method, product: model.product.name })}>
      <LayoutSkeleton shape="block" visible={size.pending} />
      <SchematicConnections figureRef={figureRef} productRef={productRef} rows={branchRows} />
      {branchRows.length ? (
        <div className="cs-bus" data-rows={branchRows.length > 1 ? 'multi' : 'single'}>
          <div className="cs-branches">
            {branchRows.map((row, rowIndex) => (
              <div className="cs-branch-row" key={rowIndex}>
                {row.map(input => (
                  <div data-testid={'schematic-input-' + input.index} className="cs-branch" key={input.index} data-linear={input.circular ? undefined : 'true'}
                    ref={branchRefs.get(input)} {...inputProps(input)}
                    style={input.circular ? { flex: '0 0 auto', width: (inputRing + 16) + 'px' } : undefined}>
                    <span data-testid={'schematic-input-usage-' + input.index} className="cs-branch-label" title={labels.get(input.index)}>{labels.get(input.index)}</span>
                    {renderMap({ overviewLabels: true, sequenceId: input.sequenceId, width: input.circular ? inputRing : undefined,
                      arcs: colored(input.highlightRanges || rangesOf(input.usedSpan, input.length, input.index)),
                      markers: inputMarkers(input) })}
                    <span className="cs-map-caption">
                      <span className="cs-map-name">
                        {detailsContext && input.sequenceId != null && input.name !== '#' + input.sequenceId && <span>#{input.sequenceId} </span>}
                        <span>{input.name}</span>
                      </span>
                      <span className="cs-map-caption-meta">
                        {input.length === null ? null : t('ui:cloningSchematic.lengthBp', { length: input.length })}
                        {input.reverseComplemented ? ' · ' + t('ui:cloningSchematic.reverse') : ''}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div data-testid="schematic-product" className="cs-product" ref={productRef} style={model.product.circular ? { width: productWidth } : undefined}>
        <span className="cs-map-caption">
          {model.product.name}
          <span className="cs-map-caption-meta">
            {t('ui:cloningSchematic.lengthBp', { length: model.product.length })}
            {' · '}
            {t(model.product.circular ? 'ui:cloningSchematic.circular' : 'ui:cloningSchematic.linear')}
          </span>
          {model.restriction && model.restriction.cutEnds.length === 2 ? (
            <span className="cs-map-caption-meta">
              {t('ui:cloningSchematic.enzymeEnds', {
                left: model.restriction.cutEnds[0].enzyme, right: model.restriction.cutEnds[1].enzyme,
              })}
            </span>
          ) : null}
        </span>
        {renderMap({ overviewLabels: true, sequenceId: model.product.sequenceId, width: model.product.circular ? productWidth : undefined,
          height: model.product.circular ? Math.min(productWidth, 320) : undefined,
          arcs: productArcs })}
      </div>
      {model.missingCutRecords ? (
        <p data-testid="schematic-cut-record-note" className="cs-cut-record-note">{t('ui:cloningSchematic.missingCutRecords')}</p>
      ) : null}
      {!detailsContext && pcr && primerIds.length ? (
        <div className="cs-primers" aria-label={t('ui:cloningSchematic.primerInputs')}>
          {pcr.primers.map(primer => (
            <span data-testid={'schematic-primer-' + primer.role} className="cs-primer-chip" key={primer.id}>
              <span className="cs-primer-role">
                {t(primer.role === 'forwardPrimer'
                  ? 'ui:cloningSchematic.forwardPrimer' : 'ui:cloningSchematic.reversePrimer')}
              </span>
              <span className="cs-primer-name">{primer.name}</span>
              <span className="cs-primer-meta">
                {[
                  primer.annealLength === null ? null : t('ui:cloningSchematic.annealedBases', { length: primer.annealLength }),
                  primer.tailLength ? t('ui:cloningSchematic.tailBases', { length: primer.tailLength })
                    : primer.tailLength === 0 ? t('ui:cloningSchematic.noTail') : null,
                ].filter(Boolean).join(' · ')}
              </span>
            </span>
          ))}
        </div>
      ) : null}
      {visibleLines.length > 0 && <div className="cs-operation">
        <ul className="cs-operation-lines">
          {visibleLines.map(line => (
            <li data-testid={'schematic-operation-' + line.key} className="cs-operation-line" key={line.key} data-kind={line.key}>
              {line.detail ? <span className="cs-bases" title={line.detail}>{line.detail}</span> : null}
              {line.text}
            </li>
          ))}
        </ul>
      </div>}
    </figure>
  );
}

export default React.memo(CloningSchematic);
