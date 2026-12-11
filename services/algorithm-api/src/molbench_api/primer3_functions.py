"""
Functions to calculate primer melting temperature using primer3.
primer3 should not be imported anywhere else.
"""

from pydantic import BaseModel, Field
from molbench_api.primers import require_primer_sequence, primer_sequence_issue
from importlib.metadata import version
from .schema_generated import ThermodynamicResult
from primer3.thermoanalysis import get_thermodynamic_limits
from primer3.bindings import (
    calc_tm as _calc_tm,
    calc_homodimer as _calc_homodimer,
    calc_hairpin as _calc_hairpin,
    calc_heterodimer as _calc_heterodimer,
    design_primers as _design_primers,
)


class PrimerDesignSettings(BaseModel):
    primer_dna_conc: float = Field(50, description='The DNA concentration in the primer solution (nM).')
    primer_salt_monovalent: float = Field(
        50, description='The monovalent salt concentration in the primer solution (mM).'
    )
    primer_salt_divalent: float = Field(
        1.5, description='The divalent salt concentration in the primer solution (mM).'
    )

    primer_dntp_conc: float = Field(0.6, description='The dNTP concentration in the primer solution (mM).')

    def to_primer3_args(self) -> dict:
        """Convert the settings to primer3 arguments."""
        return {
            'dna_conc': self.primer_dna_conc,
            'mv_conc': self.primer_salt_monovalent,
            'dv_conc': self.primer_salt_divalent,
            'dntp_conc': self.primer_dntp_conc,
        }


def primer3_calc_tm(seq: str, settings: PrimerDesignSettings) -> float:
    require_primer_sequence(seq, 'evaluated footprint', 'thermodynamics')
    return _calc_tm(seq.upper(), max_nn_length=60, **settings.to_primer3_args())


def primer3_design_primers(seq: str, seq_args: dict, global_args: dict) -> dict:
    """Design primers on a template window; primer3 is imported only in this module."""
    report = _design_primers(
        seq_args={
            'SEQUENCE_ID': 'MH1000',
            'SEQUENCE_TEMPLATE': seq,
            **seq_args,
        },
        global_args=global_args,
    )
    return report


THERMO_MODEL = 'DNA-NN-single-structure-two-state-estimate'
THERMO_UNITS = {'melting_temperature': 'degC', 'deltaG': 'cal/mol', 'deltaH': 'cal/mol', 'deltaS': 'cal/(mol*K)'}


def thermodynamic_implementation() -> dict:
    """Read the maintained compiled extension, never infer capabilities from a version string."""
    return {'package': 'primer3-py', 'version': version('primer3-py'), 'capabilities': get_thermodynamic_limits()}


def thermodynamic_limit_reason(lengths: list[int], method: str, capabilities: dict) -> str | None:
    maximum = capabilities['max_sequence_length']
    alignment = capabilities['max_alignment_length']
    if any(length > maximum for length in lengths):
        return f'Complete input length exceeds the compiled sequence limit {maximum} nt; no input was truncated.'
    if (min(lengths) if method == 'primer3-thal-any' else max(lengths)) > alignment:
        return (
            f'Complete inputs exceed the compiled alignment domain {alignment} nt '
            '(at least one heterodimer strand, or the hairpin/homodimer strand); no input was truncated.'
        )
    return None


def thermodynamic_context(settings: PrimerDesignSettings, method: str, lengths: list[int]) -> dict:
    implementation = thermodynamic_implementation()
    loop = implementation['capabilities']['max_loop']
    return {
        'method': method,
        'implementation': implementation,
        'input_scope': 'complete-physical-inputs',
        'input_lengths': lengths,
        'model': THERMO_MODEL,
        'effective_settings': {**settings.model_dump(), 'temp_c': 37.0, 'max_loop': loop},
        'limitations': [
            'DNA nearest-neighbor single-structure/two-state estimate, not a multistate melting curve or experimental guarantee.',
            f'Internal/bulge-loop enumeration uses max_loop={loop}; longer motifs are outside this search domain.',
            'A predicted structure or terminal mismatch is not a PCR success or failure prediction.',
        ],
        'units': dict(THERMO_UNITS),
    }


def _complete_structure(
    sequences: list[str], settings: PrimerDesignSettings, method: str, calculator
) -> ThermodynamicResult:
    sequences = [sequence.upper() for sequence in sequences]
    lengths = [len(sequence) for sequence in sequences]
    context = thermodynamic_context(settings, method, lengths)
    for index, sequence in enumerate(sequences):
        issue = primer_sequence_issue(sequence, f'sequence{index + 1}', 'thermodynamics')
        if issue:
            return ThermodynamicResult(status='unsupported', reason=issue['message'], reason_details=issue, **context)
    reason = thermodynamic_limit_reason(lengths, method, context['implementation']['capabilities'])
    if reason:
        return ThermodynamicResult(status='unsupported', reason=reason, **context)
    # Errors from the maintained engine are not relabeled as a successful no-structure result.
    result = calculator(
        *sequences,
        output_structure=True,
        **settings.to_primer3_args(),
        temp_c=context['effective_settings']['temp_c'],
        max_loop=context['effective_settings']['max_loop'],
    )
    if not result.structure_found:
        return ThermodynamicResult(
            status='no-structure', reason='No structure was found for the complete supplied inputs.', **context
        )
    return ThermodynamicResult(
        status='calculated',
        melting_temperature=result.tm,
        deltaG=result.dg,
        deltaH=result.dh,
        deltaS=result.ds,
        figure='\n'.join(result.ascii_structure_lines),
        **context,
    )


def primer3_calc_homodimer(seq: str, settings: PrimerDesignSettings) -> ThermodynamicResult:
    # The same complete physical oligo is present on both strands of the homodimer.
    result = _complete_structure([seq], settings, 'primer3-thal-homodimer', _calc_homodimer)
    result.input_lengths = [len(seq), len(seq)]
    return result


def primer3_calc_hairpin(seq: str, settings: PrimerDesignSettings) -> ThermodynamicResult:
    return _complete_structure([seq], settings, 'primer3-thal-hairpin', _calc_hairpin)


def primer3_calc_heterodimer(seq1: str, seq2: str, settings: PrimerDesignSettings) -> ThermodynamicResult:
    return _complete_structure([seq1, seq2], settings, 'primer3-thal-any', _calc_heterodimer)
