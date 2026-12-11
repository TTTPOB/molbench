"""Site-local Primer3 duplexes with explicit nucleotide coordinates."""

from Bio.Seq import Seq

from .strand_coordinates import forward_base

from .primer3_functions import (
    _calc_heterodimer,
    PrimerDesignSettings,
    thermodynamic_context,
    thermodynamic_limit_reason,
)


def calculate_duplex(primer: str, target: str, offset: int, strand: int, template_length: int, settings: dict):
    """Return one structure and its thermodynamics without cutting either input."""
    context = thermodynamic_context(PrimerDesignSettings(**settings), 'primer3-thal-any', [len(primer), len(target)])
    effective = context['effective_settings']
    context['units'] = {
        'tm_c': 'degC',
        'dg_cal_mol': 'cal/mol',
        'dh_cal_mol': 'cal/mol',
        'ds_cal_mol_k': 'cal/(mol*K)',
    }
    thermodynamics = {
        **context,
        'status': 'calculated',
        'tm_c': None,
        'dg_cal_mol': None,
        'dh_cal_mol': None,
        'ds_cal_mol_k': None,
        'reason': None,
    }
    if any(base not in 'ACGT' for base in target):
        thermodynamics.update(
            status='unsupported',
            reason=(
                'Ambiguous template bases have unknown pairing and nearest-neighbor parameters; '
                'Tm, deltaG, deltaH, deltaS and the min_tm decision are unavailable. '
                'Geometry is seeded semiglobal alignment, not a thermodynamic structure.'
            ),
        )
        return [], None, thermodynamics
    reason = thermodynamic_limit_reason(
        [len(primer), len(target)], 'primer3-thal-any', context['implementation']['capabilities']
    )
    if reason:
        thermodynamics.update(status='unsupported', reason=reason)
        return [], None, thermodynamics
    result = _calc_heterodimer(
        primer,
        str(Seq(target).reverse_complement()),
        mv_conc=settings['primer_salt_monovalent'],
        dv_conc=settings['primer_salt_divalent'],
        dna_conc=settings['primer_dna_conc'],
        dntp_conc=settings['primer_dntp_conc'],
        temp_c=effective['temp_c'],
        max_loop=effective['max_loop'],
        output_structure=True,
    )
    if not result.structure_found:
        thermodynamics.update(
            status='no-structure', reason='Primer3 found no duplex structure in this candidate window.'
        )
        return [], None, thermodynamics
    columns = parse_structure(result.ascii_structure, primer, target, offset, strand, template_length)
    thermodynamics.update(tm_c=result.tm, dg_cal_mol=result.dg, dh_cal_mol=result.dh, ds_cal_mol_k=result.ds)
    return columns, result.ascii_structure, thermodynamics


def parse_structure(raw: str, primer: str, target: str, offset: int, strand: int, template_length: int):
    """Decode the four Primer3 rows; outer-row nucleotides are never paired."""
    lines = raw.splitlines()
    if len(lines) != 4:
        raise ValueError('Primer3 returned an unexpected duplex structure.')
    rows = [line.partition('\t')[2] for line in lines]
    width = max(map(len, rows))
    rows = [row.ljust(width) for row in rows]
    columns = []
    primer_index = target_index = 0
    reconstructed_primer = []
    reconstructed_target = []
    for outer_primer, inner_primer, inner_target, outer_target in zip(*rows):
        p = inner_primer if inner_primer in 'ACGT' else outer_primer if outer_primer in 'ACGT' else None
        t = inner_target if inner_target in 'ACGT' else outer_target if outer_target in 'ACGT' else None
        if p is None and t is None:
            continue
        paired = inner_primer in 'ACGT' and inner_target in 'ACGT'
        if paired:
            if str(Seq(p).complement()) != t:
                raise ValueError('Primer3 paired nucleotides do not complement each other.')
            state = 'match'
        elif p is not None and t is not None and str(Seq(p).complement()) != t:
            state = 'mismatch'
        elif outer_primer == '-' and t is not None:
            state = 'template_bulge'
        elif outer_target == '-' and p is not None:
            state = 'primer_bulge'
        else:
            state = 'unpaired'
        oriented_position = (offset + target_index) % template_length
        columns.append(
            {
                'primer_index': primer_index if p is not None else None,
                'template_position': (
                    forward_base(oriented_position, template_length, strand) if t is not None else None
                ),
                'primer_base': p,
                'template_base': t,
                'paired': paired,
                'state': state,
            }
        )
        if p is not None:
            reconstructed_primer.append(p)
            primer_index += 1
        if t is not None:
            reconstructed_target.append(t)
            target_index += 1
    if ''.join(reconstructed_primer) != primer or ''.join(reconstructed_target) != str(Seq(target).complement()):
        raise ValueError('Primer3 structure does not reconstruct the complete input strands.')
    paired_indices = [index for index, column in enumerate(columns) if column['paired']]
    if paired_indices:
        for index, column in enumerate(columns):
            if (index < paired_indices[0] or index > paired_indices[-1]) and column['state'] in (
                'primer_bulge',
                'template_bulge',
            ):
                column['state'] = 'unpaired'
    return columns
