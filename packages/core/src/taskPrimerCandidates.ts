
import { businessError } from '@molbench/protocol/errors';
import type { Primer, PrimerDesign, PrimerDesignPair } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectEnvelope.ts';
import { getPcrTemplateSequenceId } from './document/projectGraph.ts';

// Record which ordinary PCR each pair belongs to; confirmation never changes its source.
function pairFor(project: ValidatedProject, template: NonNullable<PrimerDesign['templates']>[number], forwardPrimerId: number, reversePrimerId: number): PrimerDesignPair {
  if (template.sourceId !== undefined) {
    const source = project.strategy.sources.find(item => item.id === template.sourceId);
    if (!source || source.type !== 'PCRSource' || getPcrTemplateSequenceId(source) !== template.sequenceId) throw businessError('PCR_TEMPLATE_CHANGED', { v0: template.sourceId });
  }
  return { ...(template.sequenceId !== undefined ? { templateId: template.sequenceId } : {}), ...(template.span ? { span: template.span } : {}), ...(template.location ? { location: template.location } : {}), strand: template.strand ?? 1, forwardPrimerId, reversePrimerId,
    ...(template.sourceId !== undefined ? { sourceId: template.sourceId } : {}) } satisfies PrimerDesignPair;
}

export function linkTaskPrimerPairs(
  project: ValidatedProject,
  templates: NonNullable<PrimerDesign['templates']>,
  primers: Primer[],
  method?: string,
) {
  const amplified = templates.filter(template => template.amplify !== false);
  if (method === 'ebic') {
    if (templates.length !== 1 || amplified.length !== 1 || primers.length !== 4) {
      throw businessError('INCOMPLETE_PRIMER_PAIR');
    }
    const template = amplified[0];
    const [p0, p1, p2, p3] = primers.map(p => p.id);
    if (p0 === undefined || p1 === undefined || p2 === undefined || p3 === undefined) {
      throw businessError('INCOMPLETE_PRIMER_PAIR');
    }
    return [
      pairFor(project, template, p0, p1),
      pairFor(project, template, p2, p3),
    ];
  }
  if (primers.length !== 2 * amplified.length) {
    throw businessError('INCOMPLETE_PRIMER_PAIR');
  }
  let index = 0;
  return amplified.map(template => {
    const forwardPrimerId = primers[index++]?.id;
    const reversePrimerId = primers[index++]?.id;
    if (forwardPrimerId === undefined || reversePrimerId === undefined) {
      throw businessError('INCOMPLETE_PRIMER_PAIR');
    }
    return pairFor(project, template, forwardPrimerId, reversePrimerId);
  });
}
