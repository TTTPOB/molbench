import { createTranslationAnalysis } from './translations.ts';
import { createCutsiteAnalysis, type EnzymeRegistry, type RecordedMapCut, type RecordedRowCutsite } from './cutsites.ts';
import { createOrfAnalysis, type OrfSettings } from './orfs.ts';
import { type Analysis, type Content, type FrozenTranslations, type PrimerPaint, type PrimerPaints } from './types.ts';

export type AnalysisSettings = { orfs?: OrfSettings; frames?: readonly number[]; catalog?: EnzymeRegistry; enzymeNames?: readonly string[]; recorded?:{ cutsites:readonly RecordedMapCut[] } };
/** Biological dependencies only. Visibility, text measurement, camera and overlays do not belong here. */
export function createRowAnalysis() {
  const translate = createTranslationAnalysis(), findOrfs = createOrfAnalysis(), findCutsites = createCutsiteAnalysis();
  let primerKey = '', primerValue: Analysis['primers'] = [];
  return (content: Content, supplied?: FrozenTranslations, projections?: PrimerPaints, settings?: AnalysisSettings): Analysis => {
    if (content.molecule.isProtein) return { content, translations: [], orfs: [], cutsites: [], primers: [] };
    const translations = content.molecule.noSequence || settings?.recorded ? [] : translate(content.molecule, { minimumSize: settings?.orfs?.minimumSize ?? Number.MAX_SAFE_INTEGER, additionalStartCodons: settings?.orfs?.additionalStartCodons ?? false, frames: settings?.frames ?? [] }, supplied);
    const orfs = !content.molecule.noSequence && !settings?.recorded && settings?.orfs ? findOrfs(content.molecule, settings.orfs) : [];
    const cutsites = !content.molecule.noSequence && !settings?.recorded && settings?.catalog ? findCutsites({ molecule: content.molecule, catalog: settings.catalog, names: settings.enzymeNames }) : [];
    const recordedCutsites:RecordedRowCutsite[]|undefined = settings?.recorded?.cutsites.filter(cut=>cut.boundary.position>=0&&cut.boundary.position<=content.length).map((cut,index):RecordedRowCutsite=>({
      recorded:cut, annotation:{id:cut.id??'recorded-'+index,name:cut.label??'',color:cut.color??'#DBEAFE',location:{operator:'join',parts:[{boundary:cut.boundary,strand:0}]}},
      top:cut.boundary,bottom:cut.crickBoundary&&cut.crickBoundary.position>=0&&cut.crickBoundary.position<=content.length?cut.crickBoundary:null,color:cut.color??'#475569',
    }));
    const pkey = JSON.stringify([content.sequence, content.circular, content.primers.map(a => [a.id,a.location,a.bases,a.bindingSearch,a.bindingCandidateIndex,a.primerDisplayMode]),projections]);
    if (pkey !== primerKey) {
      primerValue = content.primers.map(annotation => {
        const projected = projections?.[String(annotation.id)];
        const search = annotation.bindingSearch;
        const candidate = annotation.bindingCandidateIndex == null ? undefined : search?.candidates?.[annotation.bindingCandidateIndex];
        const paint: PrimerPaint = projected ?? (search?.stale ? { status: 'stale' } : candidate?.renderable && candidate.duplex?.columns?.length && candidate.templateLocation && candidate.strand != null
          ? { status: 'ready', columns: candidate.duplex.columns, templateLocation: candidate.templateLocation, strand: candidate.strand, thermodynamics:candidate.thermodynamics??undefined,threePrime:candidate.three_prime??undefined,structure_source:typeof candidate.duplex.structure_source==='string'?candidate.duplex.structure_source:undefined }
          : { status: search ? 'unavailable' : 'source-unresolved' });
        return { annotation, paint };
      });
      const included = new Set(primerValue.map(item=>item.annotation.id));
      for (const projection of Object.values(projections ?? {})) if (projection.queryAnnotation && !projection.hidden && !included.has(projection.queryAnnotation.id)) {
        primerValue.push({annotation:projection.queryAnnotation,paint:projection});
        included.add(projection.queryAnnotation.id);
      }
      primerKey = pkey;
    }
    // Appearance updates retain the computed facts while taking current annotation labels.
    const current = new Map(content.primers.map(a => [a.id,a]));
    // Preserve caller-owned footprint evidence without inventing an oligo or recomputing its status.
    return { content, primerDisplayProjection: projections, translations, orfs, cutsites, recordedCutsites, primers: primerValue.map(p => ({ ...p, annotation:current.get(p.annotation.id) ?? p.annotation })) };
  };
}
