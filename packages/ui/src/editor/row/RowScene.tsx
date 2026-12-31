import { mapCountBadge } from '@molbench/core/editor/annotationLabelLayout';
import { cleavageEndpoint } from '@molbench/core/editor/fragmentSelection';
import React from 'react';
import { mapPrimerStyle, projectMapPrimerSymbols } from '@molbench/core/editor/primerGeometry/mapPrimerMarker';
import { mapBackbone, mapTickNumberOffset, mapTickSpacing, mapTicks } from '@molbench/core/editor/mapAxis';
import AnnotationLabelGroup from "../annotations/AnnotationLabelGroup";
import EnzymeTooltip from "../annotations/EnzymeTooltip";
import aminoAcidFillColor from '@molbench/core/editor/aminoAcidFillColor';
import { SequenceText, AnnotationSegment, rowColorRuns, type RowColorRun } from './RowPrimitives.tsx';
import { annotationColor } from '@molbench/core/editor/annotationColor';
import { labelTextColor } from '@molbench/core/editor/cutsitePaint';
import { formatCutsiteCoordinates } from '@molbench/core/editor/cutsiteDisplay';
import { t, useTranslation } from '@molbench/i18n';
import { primerDetails, primerLocationText } from '@molbench/core/editor/primerPresentation';
import type { PositionedPrimerColumn } from '@molbench/core/editor/primerGeometry/types';
import type { Location } from '@molbench/protocol/schema';
import { toDisplay } from '@molbench/protocol/coordinates';
import { extendsAnnotationSelection, type CanonicalAnnotationIntent } from '@molbench/core/editor/interactions';
import { cutsiteLabelStyle, type RowIndex, type RowModel } from '@molbench/core/editor/rowLayout';
import type { RowGlyph } from '@molbench/core/editor/rowGlyphs';
import type { SourceColorRun } from '@molbench/core/editor/types';

const keepRowStrandsClear=(target:Element)=>Array.from(target.closest('svg[data-row-number]')?.querySelectorAll('text[data-sequence-strand]')??[],node=>node.getBoundingClientRect());
function PrimerComparisonDot({glyph,label}:{glyph:RowGlyph;label:{x:number;y:number;width:number}}) {
  const {comparison,comparisonText}=primerDetails(glyph.ref.annotation,glyph.paint);
  return comparison&&<circle data-primer-comparison="different" cx={label.x+label.width+4} cy={label.y} r={2.5} fill="#c62828"><title>{comparisonText}</title></circle>;
}
function PrimerName({glyph}:{glyph:RowGlyph}) {
  const {comparison,comparisonText}=primerDetails(glyph.ref.annotation,glyph.paint);
  return <>{glyph.ref.annotation.name}{comparison&&<span data-primer-comparison="different" title={comparisonText} aria-hidden="true" style={{display:'inline-block',width:5,height:5,borderRadius:'50%',backgroundColor:'#c62828',marginLeft:4}}/>}</>;
}
function Primer({glyph,index,row,overview,hideLabel}:{glyph:RowGlyph;index:RowIndex;row:RowModel;overview:boolean;hideLabel:boolean}) {
  const geometry=glyph.geometry;
  if(!geometry&&!overview)return <AnnotationShape glyph={glyph} row={row} index={index} readOnly/>;
  const label=geometry?geometry.label:glyph.label;
  const draw=(column:PositionedPrimerColumn,key:number)=> <tspan key={key} x={column.x+(index.metrics.charWidth-index.metrics.glyphWidth)/2}
    data-primer-index={column.primer_index??undefined} data-template-position={column.template_position??undefined} data-duplex-state={column.state??undefined} data-duplex-paired={column.paired??undefined}
    fill={column.state==='match'?'#172b4d':column.state==='mismatch'?'#ff0000':column.state==='ambiguous'?'#0000ff':'#8a5a00'} style={{textDecoration:column.state==='mismatch'?'underline':'none',opacity:column.primer_index===null?0:1}}>{column.state==='ambiguous'&&<title>{t('ove:primerDrawing.ambiguousTemplateBase')}</title>}{column.displayBase==='&'?'':column.displayBase}</tspan>;
  // Inline columns are retained independently of raised physical runs.
  const bases=glyph.baseColumns??[];
  const location=glyph.paint?.templateLocation??glyph.ref.annotation.location,parts=location?.parts.filter(part=>part.span)??[],strand=glyph.paint?.strand??parts[0]?.strand??0;
  const marker=overview?projectMapPrimerSymbols({segments:glyph.segments,location,strand,rowStart:row.sourceSpan.start,rowEnd:row.sourceSpan.end,length:index.length,charWidth:index.metrics.charWidth,xStart:glyph.xStart,y:geometry?geometry.body.y+geometry.body.height/2-3:0}).map(symbol=>symbol.path).join(' '):null;
  return <g data-primer-id={String(glyph.ref.annotation.id)} data-primer-strand={glyph.paint?.strand??glyph.ref.annotation.location?.parts[0]?.strand??0}>
    {overview?<path data-primer-map-footprint="true" data-binding-start={parts[0]?.span?.start} data-binding-end={parts.at(-1)?.span?.end} d={marker??''} fill="none" stroke={mapPrimerStyle.color} strokeWidth={mapPrimerStyle.strokeWidth} strokeDasharray={strand===0?'3 2':undefined} vectorEffect="non-scaling-stroke"/>:geometry&&<>
    {geometry.bindingBands.length>0&&<rect data-primer-glyph-box="body" {...geometry.body} fill="transparent" />}
    {geometry.runs.map((run,i)=><rect key={i} data-primer-glyph-box={i} x={run.x} y={run.y} width={run.width} height={run.height} fill="transparent"/>)}
    <path data-primer-outline="true" d={geometry.outline} fill={annotationColor(glyph.ref.annotation)} fillOpacity={.25}/><path data-primer-stroke-outline="true" d={geometry.strokeOutline} fill="none" stroke={annotationColor(glyph.ref.annotation)} strokeWidth={1}/>
    <text y={geometry.body.y+geometry.body.height/2} dominantBaseline="central">{bases.map(draw)}</text>
    {geometry.runs.map((run,i)=><text key={i} y={run.y+run.height/2} dominantBaseline="central" data-primer-run={i} data-insert-bases={[...run.columns].sort((a,b)=>a.primer_index-b.primer_index).map(c=>c.displayBase).join('')} data-template-boundary={run.boundary}>{run.glyphs.map(draw)}</text>)}
    </>}
    {!hideLabel&&label&&<><text data-primer-name={glyph.ref.annotation.name??''} x={label.x} y={label.y} dominantBaseline="central">{label.text}</text><PrimerComparisonDot glyph={glyph} label={label}/></>}
  </g>;
}
function Translation({glyph,index,onAnnotation}:{glyph:RowGlyph;index:RowIndex;onAnnotation?:(intent:CanonicalAnnotationIntent)=>void}) {
  return <>{glyph.residues?.map((residue,i)=>{
    const first=residue.sliver,aa=first.aminoAcid;
    if(!aa||first.aminoAcidIndex===null)return null;
    const aminoAcidIndex=first.aminoAcidIndex,mode=index.display.aminoAcidColor??'byHydrophobicity',local=first.codonSpan??residue.span;
    const fill=aminoAcidFillColor(aa.value,mode,mode==='byFamily'?aa.colorByFamily:aa.color),arrow=Math.min(4,residue.width/3);
    const parts=glyph.ref.annotation.location?.parts,firstSpan=parts?.find(part=>part.span)?.span,lastSpan=parts?.findLast(part=>part.span)?.span;
    const location:Location={operator:'join',parts:[{span:local,strand:glyph.forward?1:-1}]};
    return <g key={i} data-translation-residue={first.aminoAcidIndex} onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();onAnnotation?.({location,ref:glyph.ref,translationKind:glyph.translationKind,additive:extendsAnnotationSelection(event)});}}>
      <title>{t('ove:translationTooltip',{name:aa.name,index:aminoAcidIndex+1,hydrophobicity:aa.hydrophobicity,mass:aa.mass,type:t(glyph.translationKind==='CDS Feature'?'ove:translationKindCds':glyph.translationKind==='ORF'?'ove:translationKindOrf':'ove:translationKindUserCreated'),start:(firstSpan?.start??local.start)+1,end:lastSpan?.end??local.end,count:glyph.aminoAcidCount??0,unit:t('ove:translationUnitAAs')})}</title>
      <path d={glyph.forward
        ? 'M'+residue.x+' 0 h'+(residue.width-arrow)+' l'+arrow+' 10 -'+arrow+' 10 H'+residue.x+' l'+arrow+' -10 Z'
        : 'M'+(residue.x+residue.width)+' 0 H'+(residue.x+arrow)+' l-'+arrow+' 10 '+arrow+' 10 H'+(residue.x+residue.width)+' l-'+arrow+' -10 Z'} fill={fill??'#eee'} stroke="#fff" strokeWidth={.5}/ >
      <text data-codon-position={first.sequenceIndex} data-amino-acid-index={aminoAcidIndex} x={residue.x+residue.width/2} y={10} textAnchor="middle" dominantBaseline="central">{aa.value}</text>
      {residue.number&&<text data-amino-acid-number={residue.number.text} x={residue.number.x} y={33} textAnchor="middle" fontSize={10}>{residue.number.text}</text>}
    </g>;
  })}</>;
}

const interactionCleavage=(glyph:RowGlyph,event:Pick<React.MouseEvent,'metaKey'|'ctrlKey'>)=>glyph.cutsite&&!('recorded'in glyph.cutsite)&&!event.metaKey&&!event.ctrlKey?cleavageEndpoint(glyph.cutsite)??undefined:undefined;
/** Choose the existing cut fact; recognition and cut boundaries are different interactions. */
function interactionLocation(glyph:RowGlyph,event:Pick<React.MouseEvent,'altKey'|'metaKey'|'ctrlKey'>):Location|null|undefined {
  const site=glyph.cutsite;
  if(!site)return glyph.paint?.templateLocation??glyph.ref.annotation.location;
  if('recorded' in site)return site.annotation.location;
  if(event.metaKey||event.ctrlKey)return site.recognition;
  const boundary=event.altKey?site.bottom:site.top;
  return site.enzyme.cutKnown===false||!boundary?site.recognition:{operator:'join',parts:[{boundary,strand:0}]};
}

function AnnotationShape({glyph,row,index,readOnly,externalLabel}:{glyph:RowGlyph;row:RowModel;index:RowIndex;readOnly:boolean;externalLabel?:boolean}) {
  const height=glyph.kind==='orf'?10:index.display.mapFeatures?14:20,y=glyph.kind==='orf'?5:0;
  if(glyph.kind==='cutsite'){
    const site=glyph.cutsite,{background,badge}=glyph.cutsiteLabel;
    const recorded='recorded' in site;
    const recognition=recorded?undefined:toDisplay(site.recognition.parts[0].span,{length:index.length,circular:index.circular});
    const enzyme=recorded?undefined:site.enzyme,name=site.annotation.name;
    const tooltipTitle=site.top?t('ove:mapCutsiteLabel',{name,position:site.top.position}):name+' · '+t('ove:recognitionInterval',recognition);
    return <EnzymeTooltip enzyme={enzyme} svg title={tooltipTitle} details={{title:name,coordinates:formatCutsiteCoordinates({recognition,top:site.top?.position,bottom:site.bottom?.position}),readOnly}} keepClear={keepRowStrandsClear}><g data-testid="sequence-enzyme-label" data-enzyme-name={enzyme?.name ?? name} data-enzyme-names={(recorded ? [name] : site.memberEnzymeNames ?? [site.enzyme.name]).join(' ')}>
      <rect data-enzyme-label-background="true" {...background} rx={3} fill={annotationColor(glyph.ref.annotation)}/ >
      {badge&&<rect {...badge} rx={5} fill="none" stroke={annotationColor(glyph.ref.annotation)} strokeWidth={1} strokeDasharray="2 2"/>}
      <text data-annotation-name={glyph.ref.annotation.name??''} x={glyph.label.x} y={glyph.label.y} fill={labelTextColor(annotationColor(glyph.ref.annotation))} fontFamily={index.metrics.fontFamily} fontSize={cutsiteLabelStyle.fontSize} fontStyle="italic" dominantBaseline="central">{glyph.label.text}</text>
    </g></EnzymeTooltip>;
  }
  const labelPosition=row.sourceSpan.start+(glyph.xStart+glyph.label.x+glyph.label.width/2)/index.metrics.charWidth;
  const labelSegment=glyph.segments.find(segment=>labelPosition>=segment.span.start&&labelPosition<segment.span.end);
  const labelColor=labelSegment?glyph.ref.annotation.location?.parts[labelSegment.partIndex]?.color??annotationColor(glyph.ref.annotation):annotationColor(glyph.ref.annotation);
  const label=!externalLabel&&<text data-annotation-name={glyph.ref.annotation.name??''} data-label-placement={glyph.label.inside?'inside':'outside'} x={glyph.label.x} y={glyph.label.y} fill={glyph.label.inside?labelTextColor(labelColor):undefined} dominantBaseline="central">{glyph.label.text}</text>;
  return <>{glyph.segments.map((segment,i)=>{
    const x=(segment.span.start-row.sourceSpan.start)*index.metrics.charWidth-glyph.xStart,width=(segment.span.end-segment.span.start)*index.metrics.charWidth;
    const part=glyph.ref.annotation.location?.parts[segment.partIndex],span=part?.span;
    const terminal=span&&(segment.strand===1?segment.span.end===(span.end%index.length||index.length):segment.span.start===span.start);
    const arrowDirection=terminal&&segment.strand===1?1:terminal&&segment.strand===-1?-1:0;
    return <AnnotationSegment key={i} data-part-index={segment.partIndex} x={x} y={y} width={width} height={height} arrowDirection={arrowDirection} fill={part?.color??annotationColor(glyph.ref.annotation)}/>;
  })}{label}{glyph.kind==='primer'&&<PrimerComparisonDot glyph={glyph} label={glyph.label}/>}</>;
}
const rulerColor = '#7d8994';
function DuplexRuler({ row, charWidth, runs }: { row: RowModel; charWidth: number; runs: readonly RowColorRun[] }) {
  const { start } = row.sourceSpan, y = (row.sequenceY + row.reverseY) / 2;
  const sizes = [{ height: 4, width: 1 }, { height: 7, width: 1.2 }, { height: 11, width: 1.8 }];
  // Batch ticks by stroke within each source run. Shorter wrapped rows mount more rulers in the same viewport.
  return <g data-duplex-ruler="true" pointerEvents="none">{runs.map(run => {
    const dStart = Math.max(run.start, row.duplexSpan.start);
    const dEnd = Math.min(run.end, row.duplexSpan.end);
    if (dStart >= dEnd) return null;
    const ticks = sizes.map(() => '');
    for (let offset = dStart; offset < dEnd; offset++) {
      const position = start + offset + 1, size = position % 10 === 0 ? 2 : position % 5 === 0 ? 1 : 0;
      const { height } = sizes[size];
      ticks[size] += 'M' + (offset + .5) * charWidth + ' ' + (y - height / 2) + 'v' + height;
    }
    return <g key={run.start} stroke={run.color ?? rulerColor}>
      <line x1={dStart * charWidth} x2={dEnd * charWidth} y1={y} y2={y} strokeWidth={1.5}/>
      {sizes.map(({ height, width }, i) => ticks[i] && <path key={height} d={ticks[i]} fill="none" strokeWidth={width}/>)}
    </g>;
  })}</g>;
}

export const RowScene=React.memo(function RowScene({row,index,viewKind='sequence',sourceColors,onAnnotation,onAnnotationEdit,onAnnotationContextMenu,onCutsiteHover,axisLabel,legendTitle,standalone}:{legendTitle?:string;standalone?:boolean;viewKind?:'sequence'|'linear';row:RowModel;index:RowIndex;sourceColors?:readonly SourceColorRun[];onAnnotation?:(intent:CanonicalAnnotationIntent)=>void;onAnnotationEdit?:(intent:CanonicalAnnotationIntent)=>void;onAnnotationContextMenu?:(intent:CanonicalAnnotationIntent,event:React.MouseEvent)=>void;onCutsiteHover?:(id:string|null)=>void;axisLabel?:(position:number)=>string|number}) {
  useTranslation();
  const legend=row.mapLegend;
  const externalNames = new Set(row.mapLabels?.flatMap(label => label.items.map(({ glyph }) => glyph.key)));
  const activate = (glyph: RowGlyph, event: React.MouseEvent) => {
    const location = interactionLocation(glyph, event);
    if (location) onAnnotation?.({ location, ref: glyph.ref, cleavage: interactionCleavage(glyph, event), translationKind: glyph.translationKind, additive: extendsAnnotationSelection(event) });
  };
  const edit = (glyph: RowGlyph, event: React.MouseEvent) => {
    if (glyph.kind === 'cutsite' || !onAnnotationEdit) return;
    const location = interactionLocation(glyph, event);
    if (location) { event.preventDefault(); event.stopPropagation(); onAnnotationEdit({ location, ref: glyph.ref, translationKind: glyph.translationKind, additive: extendsAnnotationSelection(event) }); }
  };
  const context = (glyph: RowGlyph, event: React.MouseEvent) => {
    if (event.shiftKey) return;
    const site = glyph.cutsite;
    const location = site && !('recorded' in site) ? site.recognition : interactionLocation(glyph, event);
    if (location && onAnnotationContextMenu) { event.preventDefault(); event.stopPropagation(); onAnnotationContextMenu({ location, ref: glyph.ref, translationKind: glyph.translationKind, additive: extendsAnnotationSelection(event) }, event); }
  };
  const hover = (glyph: RowGlyph, hovered: boolean) => { if (glyph.kind === 'cutsite') onCutsiteHover?.(hovered ? String(glyph.ref.annotation.id) : null); };
  const renderLabel = (glyph: RowGlyph) => {
    const primer = glyph.kind === 'primer', site = glyph.cutsite;
    const recognition = site && !('recorded' in site) ? toDisplay(site.recognition.parts[0].span, index) : undefined;
    const range = site ? formatCutsiteCoordinates({ recognition, top: site.top?.position, bottom: site.bottom?.position })
      : primerLocationText(glyph.paint?.templateLocation ?? glyph.ref.annotation.location, index);
    const details = primer ? primerDetails(glyph.ref.annotation, glyph.paint) : undefined;
    const name = glyph.ref.annotation.name || t('ove:annotation');
    const strand = glyph.ref.collection === 'features' ? glyph.segments[0]?.strand : undefined;
    const direction = strand === 1 ? ' →' : strand === -1 ? ' ←' : '';
    return { id: glyph.key, name: <>{primer && glyph.ref.annotation.name ? <PrimerName glyph={glyph}/> : name}{range && ' (' + range + ')'}{direction}</>,
      title: primer ? [name, range, details?.calculationStatus, details?.comparisonText].filter(Boolean).join('\n') : name,
      onHover: (hovered: boolean) => hover(glyph, hovered), onSelect: (event: React.MouseEvent) => activate(glyph, event),
      onDoubleClick: (event: React.MouseEvent) => edit(glyph, event), onContextMenu: (event: React.MouseEvent) => context(glyph, event) };
  };
  const {charWidth,fontFamily,fontSize}=index.metrics,origin=index.left,tickSpacing=mapTickSpacing(charWidth,index.display.axisNumbers!==false);
  const length=row.sourceSpan.end-row.sourceSpan.start,ticks:number[]=[];
  const runs=React.useMemo(()=>sourceColors&&rowColorRuns(sourceColors,row.sourceSpan),[sourceColors,row.sourceSpan]);
  const plain=React.useMemo<RowColorRun[]>(()=>[{start:0,end:row.sourceSpan.end-row.sourceSpan.start}],[row.sourceSpan]);
  if(row.sourceSpan.start===0&&length)ticks.push(0);
  for(let position=Math.ceil((row.sourceSpan.start+1)/tickSpacing)*tickSpacing;position<=row.sourceSpan.end;position+=tickSpacing){
    if(position!==1)ticks.push(position-row.sourceSpan.start-1);
  }
  const paint = <g transform={'translate('+origin+',0)'}>
      {index.display.sequence!==false?<SequenceText bases={row.sequence} span={row.watsonSpan} charWidth={charWidth} y={row.sequenceY} colors={!!index.display.sequenceColors} runs={runs} data-sequence-strand={1}/>:<g data-sequence-backbone="true" aria-label={!index.isProtein&&(row.watsonSpan.end>row.watsonSpan.start||row.crickSpan.end>row.crickSpan.start)?t('ove:dnaBackbone'):undefined} strokeWidth={mapBackbone.strokeWidth}>
        {(runs??plain).map(run=>{
          const wStart=Math.max(run.start,row.watsonSpan.start),wEnd=Math.min(run.end,row.watsonSpan.end);
          const cStart=Math.max(run.start,row.crickSpan.start),cEnd=Math.min(run.end,row.crickSpan.end);
          if(wStart>=wEnd&&cStart>=cEnd)return null;
          return <g key={run.start} stroke={run.color??mapBackbone.color}>
            {wStart<wEnd&&<line x1={wStart*charWidth} x2={wEnd*charWidth} y1={row.sequenceY-mapBackbone.gap/2} y2={row.sequenceY-mapBackbone.gap/2}/>}
            {cStart<cEnd&&<line x1={cStart*charWidth} x2={cEnd*charWidth} y1={row.sequenceY+mapBackbone.gap/2} y2={row.sequenceY+mapBackbone.gap/2}/>}
          </g>;
        })}
      </g>}
      {index.display.reverseSequence&&<SequenceText bases={row.complement} span={row.crickSpan} charWidth={charWidth} y={row.reverseY} colors={!!index.display.sequenceColors} runs={runs} data-sequence-strand={-1}/>}
      {index.display.reverseSequence&&index.display.sequence!==false&&charWidth>=7&&<DuplexRuler row={row} charWidth={charWidth} runs={runs??plain}/>}
      {index.display.fivePrimeThreePrimeHints&&<g data-end-hints="true" fontSize={9} fill="#607080">
        {row.endHints.watsonLeft&&<text data-end-hint="watson-left" x={row.endHints.watsonLeft.col*charWidth-2} y={index.display.sequence===false?row.sequenceY-mapBackbone.gap/2-5:row.sequenceY} textAnchor="end" dominantBaseline="central">{row.endHints.watsonLeft.label}{row.endHints.watsonLeft.chemistry&&<title>{row.endHints.watsonLeft.chemistry==='P'?t('ove:fivePrimePhosphate'):t('ove:fivePrimeHydroxyl')}</title>}</text>}
        {row.endHints.crickLeft&&<text data-end-hint="crick-left" x={row.endHints.crickLeft.col*charWidth-2} y={index.display.sequence===false?row.sequenceY+mapBackbone.gap/2+5:row.reverseY} textAnchor="end" dominantBaseline="central">{row.endHints.crickLeft.label}</text>}
        {row.endHints.watsonRight&&<text data-end-hint="watson-right" x={row.endHints.watsonRight.col*charWidth+2} y={index.display.sequence===false?row.sequenceY-mapBackbone.gap/2-5:row.sequenceY} textAnchor="start" dominantBaseline="central">{row.endHints.watsonRight.label}</text>}
        {row.endHints.crickRight&&<text data-end-hint="crick-right" x={row.endHints.crickRight.col*charWidth+2} y={index.display.sequence===false?row.sequenceY+mapBackbone.gap/2+5:row.reverseY} textAnchor="start" dominantBaseline="central">{row.endHints.crickRight.label}{row.endHints.crickRight.chemistry&&<title>{row.endHints.crickRight.chemistry==='P'?t('ove:fivePrimePhosphate'):t('ove:fivePrimeHydroxyl')}</title>}</text>}
      </g>}
      {row.glyphs.map(glyph=><g key={glyph.key} data-annotation-id={String(glyph.ref.annotation.id)} data-annotation-collection={glyph.ref.collection} data-translation-kind={glyph.translationKind} transform={'translate('+glyph.xStart+','+glyph.y+')'}
        onPointerEnter={()=>hover(glyph,true)} onPointerLeave={()=>hover(glyph,false)}
        onDoubleClick={event=>edit(glyph,event)} onContextMenu={event=>context(glyph,event)}
        onPointerDown={event=>{if(event.button===0){event.preventDefault();event.stopPropagation();activate(glyph,event);}}}>
        <title>{glyph.ref.collection==='primers'||glyph.paint!==undefined?(()=>{const details=primerDetails(glyph.ref.annotation,glyph.paint);return [glyph.ref.annotation.name,details.calculationStatus,glyph.paint?.message,details.threePrimeText,details.comparisonText].filter(Boolean).join('\n');})():glyph.cutsite&&!('recorded' in glyph.cutsite)?glyph.ref.annotation.name+' ('+glyph.cutsite.numberOfSites+')':glyph.ref.annotation.name??''}</title>
        {glyph.kind==='primer'?<Primer glyph={glyph} index={index} row={row} overview={viewKind==='linear'} hideLabel={row.mapLabels!==undefined}/>:glyph.kind==='translation'?<Translation glyph={glyph} index={index} onAnnotation={onAnnotation}/>:<AnnotationShape glyph={glyph} row={row} index={index} readOnly={!onAnnotationEdit} externalLabel={externalNames.has(glyph.key)}/>}
      </g>)}
      {row.labelGroups.map(({ bounds, glyphs }) => <foreignObject key={glyphs[0].key} {...bounds}>
        <AnnotationLabelGroup items={glyphs} renderLabel={renderLabel} hiddenCount={glyphs.length - 1}
          heading={viewKind === 'sequence' ? t('ove:annotationGroup.rowList') : undefined}/>
      </foreignObject>)}
      {row.mapLabels?.flatMap(label=>label.items.map(({glyph,anchorX,anchorY})=>anchorY===null?null:<line key={glyph.key} data-map-label-for={String(glyph.ref.annotation.id)} data-map-label-collection={glyph.ref.collection} x1={anchorX} y1={anchorY} x2={Math.max(label.left,Math.min(anchorX,label.left+label.width))} y2={label.top+label.height/2} stroke={glyph.kind==='primer'?mapPrimerStyle.color:'#202b33'} strokeWidth={1} opacity={glyph.kind==='primer'?.6:.25} pointerEvents="none"/>))}
      {row.mapLabels?.map(label=>{

        const primary=label.items[0].glyph,cut=primary.kind==='cutsite';
        const badge = label.printLabel?.badge, centerY = label.top + label.height / 2;
        const nameLeft = label.left + (badge ? badge.width + mapCountBadge.gap : 0);
        const cutLabelWidth = Math.min(label.width, (label.printLabel?.width ?? primary.label.width) + 2 * cutsiteLabelStyle.padding);
        return <g key={'map-label:'+primary.key}>
          {label.disclosure&&!index.display.mapPrimerLegend?<foreignObject x={label.left} y={label.top} width={label.width} height={label.height+4}>
            <AnnotationLabelGroup items={label.items} renderLabel={item => renderLabel(item.glyph)} primaryText={label.showName&&primary.ref.annotation.name?(primary.kind==='primer'?<PrimerName glyph={primary}/>:primary.ref.annotation.name):undefined}/ >
          </foreignObject>:<g data-testid={cut?'linear-enzyme-label':undefined} data-annotation-id={String(primary.ref.annotation.id)} data-annotation-collection={primary.ref.collection} onPointerEnter={()=>{if(cut)onCutsiteHover?.(String(primary.ref.annotation.id));}} onPointerLeave={()=>{if(cut)onCutsiteHover?.(null);}} onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();activate(primary,event);}} onDoubleClick={event=>edit(primary,event)} onContextMenu={event=>context(primary,event)}>
            {cut?<g transform={'translate('+nameLeft+','+label.top+')'}><AnnotationShape glyph={{...primary,label:{...primary.label,text:label.printLabel?.text??primary.label.text,x:cutsiteLabelStyle.padding,y:label.height/2},cutsiteLabel:{background:{x:0,y:0,width:cutLabelWidth,height:label.height},emphasis:{x:-2,y:-2,width:cutLabelWidth+4,height:label.height+4},badge:primary.cutsiteLabel.badge?{x:-2,y:-2,width:cutLabelWidth+4,height:label.height+4}:undefined}}} row={row} index={index} readOnly={!onAnnotationEdit}/></g>:<>
              <title>{primary.kind==='primer'?primerDetails(primary.ref.annotation,primary.paint).calculationStatus:primary.ref.annotation.name}</title>
              <text data-primer-name={primary.kind==='primer'?primary.ref.annotation.name??'':undefined} data-annotation-name={primary.kind==='primer'?undefined:primary.ref.annotation.name??''} x={nameLeft} y={centerY} fill={primary.kind==='primer'?mapPrimerStyle.color:undefined} paintOrder="stroke" stroke="white" strokeWidth={3} strokeLinejoin="round" dominantBaseline="central">{label.printLabel?.text??primary.ref.annotation.name}</text>
              {primary.kind==='primer'&&<PrimerComparisonDot glyph={primary} label={{x:label.left,y:label.top+label.height/2,width:label.width}}/>}
            </>}
            {badge && <g transform={'translate(' + label.left + ',' + centerY + ')'}>
              <rect y={-fontSize * .68} width={badge.width} height={fontSize * 1.36} rx={fontSize * .68} {...mapCountBadge.frame}/>
              <text x={badge.width / 2} textAnchor="middle" dominantBaseline="central" fill={mapCountBadge.ink}>{badge.text}</text>
            </g>}
          </g>}
        </g>;
      })}
      {legend&&<g data-map-primer-legend="true"><text y={legend.y} fontWeight="bold">{legendTitle ?? t('ove:annotationGroup.list')}</text>{legend.lines.map((line,number)=><text key={number} y={legend.y+(number+1)*fontSize*1.4}>{line}</text>)}</g>}
      {index.display.axis&&<g data-row-axis="true" stroke={mapTicks.color} strokeWidth={mapTicks.strokeWidth}>{index.display.sequence!==false&&<path d={'M0 '+row.axisY+' H'+length*charWidth}/>}
        {ticks.map(offset=><g key={offset}>
          <line x1={(offset+.5)*charWidth} x2={(offset+.5)*charWidth} y1={row.axisY} y2={row.axisY+mapTicks.length}/>
          {index.display.axisNumbers!==false&&<text x={(offset+.5)*charWidth} y={row.axisY+mapTickNumberOffset} stroke="none" textAnchor="middle" dominantBaseline="central" fontSize={mapTicks.numberFontSize}>{axisLabel?.(row.sourceSpan.start+offset)??row.sourceSpan.start+offset+1}</text>}
        </g>)}
      </g>}
    </g>;
  if (standalone) return <g fontFamily={fontFamily} fontSize={fontSize} transform={'translate(0,'+row.top+')'}>{paint}</g>;
  return <svg data-testid="sequence-row" data-row-font-size={fontSize} data-row-has-next={row.sourceSpan.end<index.length?"true":undefined} data-row-number={row.number} data-row-start={row.sourceSpan.start} width={index.width} height={row.height} style={{position:'absolute',top:row.top,left:0,overflow:'visible',fontFamily,fontSize}}>{paint}</svg>;
});
