import React from 'react';
import { endGeometry } from '@molbench/core/endState';
import { formatSequenceForOverhangDisplay } from '@molbench/utils/sequenceDisplay';

import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { Candidate } from '@molbench/core/document/controller';

type MaterialRecord = ValidatedProject['strategy']['sequences'][number];
interface Props {
  sequenceData?: Pick<NonNullable<MaterialRecord['molecular_content']>, 'sequence' | 'overhang_crick_3prime' | 'overhang_watson_3prime'>;
  sequence?: Candidate['sequence'];
}

function OverhangsDisplay({ sequenceData }: Props) {
  if (sequenceData === undefined) return null;
  const geometry = endGeometry(sequenceData);
  if (geometry.overhang_crick_3prime === 0 && geometry.overhang_watson_3prime === 0) return null;
  const { watson, crick, middle } = formatSequenceForOverhangDisplay(
    sequenceData.sequence,
    geometry.overhang_crick_3prime,
    geometry.overhang_watson_3prime,
  );

  return (
    <div className="overhang-representation">
      {watson}
      <br />
      {middle}
      <br />
      {crick}
    </div>
  );
}

export default OverhangsDisplay;
