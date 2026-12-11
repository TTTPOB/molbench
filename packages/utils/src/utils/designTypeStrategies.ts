import type { Identifier, MoleculeRecord, PrimerDesignTemplate } from '@molbench/protocol/schema';
import type { SequencedMolecule } from './sequenceValidation.ts';
import { toInsdc } from '@molbench/utils/coordinates';

type BuildInput = {
  sequences: readonly MoleculeRecord[];
  sequenceIds: readonly Identifier[];
  rois: readonly { location: NonNullable<PrimerDesignTemplate['location']> }[];
  fragmentOrientations: readonly string[];
  spacers: readonly string[];
  isAmplified: readonly boolean[];
  moleculesById: Readonly<Record<Identifier, SequencedMolecule>>;
  paramsForRequest: Readonly<Record<string, unknown>>;
  circularAssembly: boolean;
};
const designTypeStrategies = {
  simple_pair: {
    buildRequest<Params extends BuildInput['paramsForRequest']>({ sequences, sequenceIds, rois, fragmentOrientations, spacers, moleculesById, paramsForRequest }: Omit<BuildInput, 'paramsForRequest'> & { paramsForRequest: Params }) {
      return {
        endpoint: 'simple_pair' as const,
        params: { ...paramsForRequest },
        requestData: {
          pcr_template: {
            sequence: { ...moleculesById[sequenceIds[0]], id: sequenceIds[0] },
            location: toInsdc({ ...rois[0].location, parts: rois[0].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: moleculesById[sequenceIds[0]].sequence.length, circular: !!moleculesById[sequenceIds[0]].circular }),
            forward_orientation: fragmentOrientations[0] === 'forward',
          },
          spacers,
        },
      };
    },
  },

  // Gateway BP mirrors simple_pair: one amplified insert template, arm choice lives in params.
  gateway_bp: {
    buildRequest<Params extends BuildInput['paramsForRequest']>({ sequences, sequenceIds, rois, fragmentOrientations, spacers, moleculesById, paramsForRequest }: Omit<BuildInput, 'paramsForRequest'> & { paramsForRequest: Params }) {
      return {
        endpoint: 'gateway_bp' as const,
        params: { ...paramsForRequest },
        requestData: {
          pcr_template: {
            sequence: { ...moleculesById[sequenceIds[0]], id: sequenceIds[0] },
            location: toInsdc({ ...rois[0].location, parts: rois[0].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: moleculesById[sequenceIds[0]].sequence.length, circular: !!moleculesById[sequenceIds[0]].circular }),
            forward_orientation: fragmentOrientations[0] === 'forward',
          },
          spacers,
        },
      };
    },
  },


  homologous_recombination: {
    buildRequest<Params extends BuildInput['paramsForRequest']>({ sequences, sequenceIds, rois, fragmentOrientations, spacers, moleculesById, paramsForRequest }: Omit<BuildInput, 'paramsForRequest'> & { paramsForRequest: Params }) {
      const [insertId, targetId] = sequenceIds;
      return {
        endpoint: 'homologous_recombination' as const,
        params: { ...paramsForRequest },
        requestData: {
          pcr_template: {
            sequence: { ...moleculesById[insertId], id: insertId },
            location: toInsdc({ ...rois[0].location, parts: rois[0].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: moleculesById[insertId].sequence.length, circular: !!moleculesById[insertId].circular }),
            forward_orientation: fragmentOrientations[0] === 'forward',
          },
          homologous_recombination_target: {
            sequence: { ...moleculesById[targetId], id: targetId },
            location: toInsdc({ ...rois[1].location, parts: rois[1].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: moleculesById[targetId].sequence.length, circular: !!moleculesById[targetId].circular }),
            forward_orientation: fragmentOrientations[1] === 'forward',
          },
          spacers,
        },
      };
    },
  },


  gibson_assembly: {
    buildRequest<Params extends BuildInput['paramsForRequest']>({ sequences, sequenceIds, rois, fragmentOrientations, spacers, isAmplified, moleculesById, paramsForRequest, circularAssembly }: Omit<BuildInput, 'paramsForRequest'> & { paramsForRequest: Params }) {
      return {
        endpoint: 'gibson_assembly' as const,
        params: { ...paramsForRequest, circular: circularAssembly },
        requestData: {
          pcr_templates: sequenceIds.map((id, index) => ({
            sequence: { ...moleculesById[id], id },
            location: isAmplified[index]
              ? toInsdc({ ...rois[index].location, parts: rois[index].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: moleculesById[id].sequence.length, circular: !!moleculesById[id].circular })
              : null,
            forward_orientation: fragmentOrientations[index] === 'forward',
          })),
          spacers,
        },
      };
    },
  },


  ebic: {
    buildRequest<Params extends BuildInput['paramsForRequest']>({ rois, fragmentOrientations, moleculesById, sequenceIds, paramsForRequest }: Omit<BuildInput, 'paramsForRequest'> & { paramsForRequest: Params }) {
      const [id] = sequenceIds;
      const molecule = moleculesById[id];
      const { ebic_settings: ebicSettings, ...query } = paramsForRequest;
      return {
        endpoint: 'ebic' as const,
        params: { ...query },
        requestData: {
          template: {
            sequence: { ...molecule, id },
            location: toInsdc({ ...rois[0].location, parts: rois[0].location.parts.map(part => ({ ...part, strand: 1 })) }, { length: molecule.sequence.length, circular: !!molecule.circular }),
            forward_orientation: fragmentOrientations[0] === 'forward',
          },
          ...(ebicSettings !== undefined ? { ebic_settings: ebicSettings } : {}),
        },
      };
    },
  },


};

export default designTypeStrategies;
