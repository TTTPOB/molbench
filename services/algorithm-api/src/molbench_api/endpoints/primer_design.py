from molbench_api.molecule_adapter import molecule_to_dseqrecord
from molbench_api.schema_generated import (
    PrimerDetailsResponse,
    ThermodynamicResult,
    PrimerDesignResponse,
    PrimerDesignBinding,
)
from fastapi import Body, Query, HTTPException
from Bio.Restriction import RestrictionBatch
from Bio.SeqUtils import gc_fraction

from molbench_api.temp_functions import pydna_primer_to_primer_model

from ..dna_functions import get_invalid_enzyme_names
from ..coordinates import parse_insdc
from molbench_api.primers import require_primer_sequence, primer_sequence_issue
from molbench_api.pydantic_models import PrimerDesignQuery
from ..ebic.primer_design import ebic_primers
from ..ebic.primer_design_settings import EbicPrimer3Settings
from ..primer_design import (
    gateway_bp_primers,
    gibson_assembly_primers,
    homologous_recombination_primers,
    simple_pair_primers,
)
from ..primer3_functions import (
    primer3_calc_tm,
    PrimerDesignSettings,
    primer3_calc_homodimer,
    primer3_calc_hairpin,
    primer3_calc_heterodimer,
    thermodynamic_implementation,
)
from ..get_router import get_router
from typing import Literal
from pydna.utils import concrete_3prime_length
import copy

router = get_router()


def design_bindings(primers, templates):
    # Keep the original response-slot and template identity even for unamplified fragments.
    return [
        PrimerDesignBinding(
            primer_index=index,
            template_index=index // 2,
            template_sequence_id=templates[index // 2].sequence.id,
            template_strand=1 if templates[index // 2].forward_orientation else -1,
            annealing_sequence=str(primer.footprint).upper(),
            tail=str(primer.tail).upper(),
        )
        for index, primer in enumerate(primers)
        if primer is not None
    ]


def ebic_bindings(primers, template_query):
    """EBIC's four primers all amplify the same template, so every binding slots into it."""
    return [
        PrimerDesignBinding(
            primer_index=index,
            template_index=0,
            template_sequence_id=template_query.sequence.id,
            template_strand=1 if template_query.forward_orientation else -1,
            annealing_sequence=str(primer.footprint).upper(),
            tail=str(primer.tail).upper(),
        )
        for index, primer in enumerate(primers)
    ]


def validate_spacers(spacers: list[str] | None, nb_templates: int, circular: bool):
    if spacers is None:
        return

    if circular and len(spacers) != nb_templates:
        raise HTTPException(
            422, 'The number of spacers must be the same as the number of templates when the assembly is circular.'
        )
    if not circular and len(spacers) != (nb_templates + 1):
        raise HTTPException(
            422, 'The number of spacers must be one more than the number of templates when the assembly is linear.'
        )
    for index, spacer in enumerate(spacers):
        require_primer_sequence(spacer, f'spacer {index + 1}', 'primer_design', iupac=True, allow_empty=True)


@router.post('/primer_design/gibson_assembly', response_model=PrimerDesignResponse, response_model_exclude_unset=True)
def primer_design_gibson_assembly(
    pcr_templates: list[PrimerDesignQuery] = Body(
        ...,
        description='''The templates to design primers for. If the location is not
        provided for a pcr_template, primers won't be designed for that part (the part will be included
        in the Gibson as is).''',
        min_length=1,
    ),
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
    spacers: list[str] | None = Body(
        None,
        description='Spacers to add between the restriction site and the 5\' end of the primer footprint (the part that binds the DNA).',
    ),
    homology_length: int = Query(..., description='The length of the homology region in bps.'),
    minimal_hybridization_length: int = Query(
        ..., description='The minimal length of the hybridization region in bps.'
    ),
    target_tm: float = Query(
        ..., description='The desired melting temperature for the hybridization part of the primer.'
    ),
    circular: bool = Query(False, description='Whether the assembly is circular.'),
):
    """Design primers for Gibson assembly. If the location is not provided for a pcr_template, primers won't be designed for that part."""

    # Validate the spacers
    validate_spacers(spacers, len(pcr_templates), circular)
    templates = list()
    amplify_templates = list()
    for query in pcr_templates:
        dseqr = molecule_to_dseqrecord(query.sequence, for_algorithm=True)
        if query.location is not None:
            try:
                location = parse_insdc(query.location, len(dseqr), dseqr.circular)
            except ValueError as error:
                raise HTTPException(422, f'Invalid template coordinates: {error}') from error
            template = location.extract(dseqr)
            if not query.forward_orientation:
                template = template.reverse_complement()
            # For naming the primers
            template.name = dseqr.name
            template.id = dseqr.id
            amplify_templates.append(True)
        else:
            template = copy.deepcopy(dseqr)
            amplify_templates.append(False)
        templates.append(template)
    try:
        primers = gibson_assembly_primers(
            templates,
            homology_length,
            minimal_hybridization_length,
            target_tm,
            circular,
            spacers,
            tm_func=lambda x: primer3_calc_tm(x, settings),
            amplify_templates=amplify_templates,
        )
    except ValueError as e:
        raise HTTPException(400, *e.args)

    return {
        'primers': [pydna_primer_to_primer_model(primer) if primer is not None else None for primer in primers],
        'bindings': design_bindings(primers, pcr_templates),
    }


@router.post(
    '/primer_design/homologous_recombination', response_model=PrimerDesignResponse, response_model_exclude_unset=True
)
def primer_design_homologous_recombination(
    pcr_template: PrimerDesignQuery,
    homologous_recombination_target: PrimerDesignQuery,
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
    spacers: list[str] | None = Body(
        None,
        description='Spacers to add between the homology arm and the 5\'= end of the insert binding region.',
    ),
    homology_length: int = Query(..., description='The length of the homology region in bps.'),
    minimal_hybridization_length: int = Query(
        ..., description='The minimal length of the hybridization region in bps.'
    ),
    target_tm: float = Query(
        ..., description='The desired melting temperature for the hybridization part of the primer.'
    ),
):
    """Design HR primers that amplify the insert and carry homology arms from the HR target flanking the insertion site."""

    if spacers is not None and len(spacers) != 2:
        raise HTTPException(422, 'The number of spacers must be exactly two.')
    for index, spacer in enumerate(spacers or []):
        require_primer_sequence(spacer, f'spacer {index + 1}', 'primer_design', iupac=True, allow_empty=True)

    insert = molecule_to_dseqrecord(pcr_template.sequence, for_algorithm=True)
    try:
        insert_loc = parse_insdc(pcr_template.location, len(insert), insert.circular)
    except ValueError as error:
        raise HTTPException(422, f'Invalid insert coordinates: {error}') from error

    hr_seq = molecule_to_dseqrecord(homologous_recombination_target.sequence, for_algorithm=True)
    if homologous_recombination_target.location is None:
        raise HTTPException(422, 'The HR target needs an insertion site location.')
    try:
        hr_loc = parse_insdc(homologous_recombination_target.location, len(hr_seq), hr_seq.circular)
    except ValueError as error:
        raise HTTPException(422, f'Invalid HR target coordinates: {error}') from error

    try:
        primers = homologous_recombination_primers(
            insert,
            insert_loc,
            hr_seq,
            hr_loc,
            homology_length,
            minimal_hybridization_length,
            pcr_template.forward_orientation,
            target_tm,
            spacers,
            tm_func=lambda x: primer3_calc_tm(x, settings),
        )
    except ValueError as e:
        raise HTTPException(400, *e.args)

    return {
        'primers': [pydna_primer_to_primer_model(primer) for primer in primers],
        'bindings': design_bindings(primers, [pcr_template]),
    }


@router.post('/primer_design/ebic', response_model=PrimerDesignResponse, response_model_exclude_unset=True)
def primer_design_ebic(
    template: PrimerDesignQuery,
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
    ebic_settings: EbicPrimer3Settings = Body(
        description='EBIC primer3 settings, pre-filled with the amanda defaults.',
        default_factory=EbicPrimer3Settings,
    ),
    max_inside: int = Query(50, description='The maximum distance the primer footprint may sit inside the site.'),
    max_outside: int = Query(20, description='The maximum distance from the site boundary outside the padding.'),
    target_tm: float = Query(
        61, description='The desired melting temperature for the hybridization part of the primer.'
    ),
    target_tm_tolerance: float = Query(3, description='The allowed melting temperature deviation around target_tm.'),
    padding_left: int = Query(1000, description='The homology arm length kept on the left of the site.'),
    padding_right: int = Query(1000, description='The homology arm length kept on the right of the site.'),
):
    """Design the four EBIC primers amplifying both homology arms flanking the ROI."""
    dseqr = molecule_to_dseqrecord(template.sequence, for_algorithm=True)
    if template.location is None:
        raise HTTPException(422, 'The EBIC template needs a location.')
    try:
        location = parse_insdc(template.location, len(dseqr), dseqr.circular)
    except ValueError as error:
        raise HTTPException(422, f'Invalid template coordinates: {error}') from error

    try:
        primers = ebic_primers(
            dseqr,
            location,
            max_inside,
            max_outside,
            target_tm,
            target_tm_tolerance,
            padding_left,
            padding_right,
            settings,
            ebic_settings,
        )
    except ValueError as error:
        raise HTTPException(400, *error.args) from error

    return {
        'primers': [pydna_primer_to_primer_model(primer) for primer in primers],
        'bindings': ebic_bindings(primers, template),
    }


@router.post('/primer_design/simple_pair', response_model=PrimerDesignResponse, response_model_exclude_unset=True)
def primer_design_simple_pair(
    pcr_template: PrimerDesignQuery,
    spacers: list[str] | None = Body(
        None,
        description='Spacers to add between the restriction site and the 5\' end of the primer footprint (the part that binds the DNA).',
    ),
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
    minimal_hybridization_length: int = Query(
        ..., description='The minimal length of the hybridization region in bps.'
    ),
    target_tm: float = Query(
        ..., description='The desired melting temperature for the hybridization part of the primer.'
    ),
    left_enzyme: str | None = Query(None, description='The restriction enzyme for the left side of the sequence.'),
    right_enzyme: str | None = Query(None, description='The restriction enzyme for the right side of the sequence.'),
    left_enzyme_inverted: bool = Query(False, description='Whether the left enzyme site is inverted.'),
    right_enzyme_inverted: bool = Query(False, description='Whether the right enzyme site is inverted.'),
    filler_bases: str = Query(
        'TTT',
        description='These bases are added to the 5\' end of the primer to ensure proper restriction enzyme digestion.',
    ),
):
    """
    Design primers for restriction ligation. If the restriction site contains ambiguous bases, the primer bases will
    be chosen by order of appearance in the dictionary `ambiguous_dna_values` from `Bio.Data.IUPACData`.
    """

    require_primer_sequence(filler_bases, 'filler_bases', 'primer_design', iupac=True, allow_empty=True)

    invalid_enzymes = get_invalid_enzyme_names([left_enzyme, right_enzyme])
    if len(invalid_enzymes):
        raise HTTPException(404, 'These enzymes do not exist: ' + ', '.join(invalid_enzymes))

    validate_spacers(spacers, 1, False)

    dseqr = molecule_to_dseqrecord(pcr_template.sequence, for_algorithm=True)
    try:
        location = parse_insdc(pcr_template.location, len(dseqr), dseqr.circular)
    except ValueError as error:
        raise HTTPException(422, f'Invalid template coordinates: {error}') from error
    template = location.extract(dseqr)
    if not pcr_template.forward_orientation:
        template = template.reverse_complement()
    template.name = dseqr.name
    template.id = dseqr.id
    # This is to my knowledge the only way to get the enzymes
    rb = RestrictionBatch()
    try:
        primers = simple_pair_primers(
            template,
            minimal_hybridization_length,
            target_tm,
            rb.format(left_enzyme) if left_enzyme is not None else None,
            rb.format(right_enzyme) if right_enzyme is not None else None,
            filler_bases,
            spacers,
            left_enzyme_inverted,
            right_enzyme_inverted,
            tm_func=lambda x: primer3_calc_tm(x, settings),
        )
    except ValueError as e:
        raise HTTPException(400, *e.args)

    return {
        'primers': [pydna_primer_to_primer_model(primer) for primer in primers],
        'bindings': design_bindings(primers, [pcr_template]),
    }


@router.post('/primer_design/gateway_bp', response_model=PrimerDesignResponse, response_model_exclude_unset=True)
def primer_design_gateway_bp(
    pcr_template: PrimerDesignQuery,
    spacers: list[str] | None = Body(
        None,
        description='Spacers between the attB arm and the 5\' end of the primer footprint.',
    ),
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
    left_site: Literal['attB1', 'attB2', 'attB3', 'attB4', 'attB5'] = Query(
        ..., description='Gateway attB arm on the left end of the insert.'
    ),
    right_site: Literal['attB1', 'attB2', 'attB3', 'attB4', 'attB5'] = Query(
        ..., description='Gateway attB arm on the right end of the insert.'
    ),
    left_strand: int = Query(
        1, description='Strand orientation of the left attB arm to place on the amplified top strand (1 or -1).'
    ),
    right_strand: int = Query(
        -1, description='Strand orientation of the right attB arm to place on the amplified top strand (1 or -1).'
    ),
    filler_bases: str = Query('GGGG', description='Neutral bases at the 5\' end of each primer.'),
    minimal_hybridization_length: int = Query(..., description='Minimal length of the hybridization region in bps.'),
    target_tm: float = Query(..., description='Desired melting temperature for the hybridization part of the primer.'),
):
    """Design Gateway BP primers: amplify the insert and cap each end with an attB arm."""

    require_primer_sequence(filler_bases, 'filler_bases', 'primer_design', iupac=True, allow_empty=True)
    # Gateway BP is always a linear insert amplification: two spacers, exactly one template.
    validate_spacers(spacers, 1, False)
    for value, name in ((left_strand, 'left_strand'), (right_strand, 'right_strand')):
        if value not in (1, -1):
            raise HTTPException(422, f'{name} must be 1 or -1.')

    dseqr = molecule_to_dseqrecord(pcr_template.sequence, for_algorithm=True)
    if pcr_template.location is None:
        template = copy.deepcopy(dseqr)
    else:
        try:
            location = parse_insdc(pcr_template.location, len(dseqr), dseqr.circular)
        except ValueError as error:
            raise HTTPException(422, f'Invalid template coordinates: {error}') from error
        template = location.extract(dseqr)
    if not pcr_template.forward_orientation:
        template = template.reverse_complement()
    template.name = dseqr.name
    template.id = dseqr.id

    try:
        primers = gateway_bp_primers(
            template,
            minimal_hybridization_length,
            target_tm,
            left_site,
            right_site,
            left_strand,
            right_strand,
            filler_bases,
            spacers,
            tm_func=lambda x: primer3_calc_tm(x, settings),
        )
    except ValueError as error:
        raise HTTPException(400, *error.args)

    return {
        'primers': [pydna_primer_to_primer_model(primer) for primer in primers],
        'bindings': design_bindings(primers, [pcr_template]),
    }


@router.post('/primer_details', response_model=PrimerDetailsResponse)
def primer_details(
    sequence: str = Body(..., description='Primer sequence'),
    sequence_scope: Literal['complete-primer', 'annealing-region'] = Body(default='complete-primer'),
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
):
    """Get information about a primer"""
    require_primer_sequence(sequence, 'sequence', 'thermodynamics', iupac=sequence_scope == 'complete-primer')
    sequence = sequence.upper()
    concrete_length = concrete_3prime_length(sequence)
    tail_length = len(sequence) - concrete_length
    if not concrete_length:
        require_primer_sequence(sequence, 'sequence', 'thermodynamics')
    tm = primer3_calc_tm(sequence[tail_length:], settings)
    gc_content = gc_fraction(sequence)

    homodimer = primer3_calc_homodimer(sequence, settings)
    hairpin = primer3_calc_hairpin(sequence, settings)

    return {
        'melting_temperature': None if tail_length else tm,
        'melting_temperature_status': 'unsupported' if tail_length else 'calculated',
        'melting_temperature_method': (
            None
            if tail_length
            else 'primer3-oligotm-nearest-neighbor'
            if len(sequence) <= 60
            else 'primer3-oligotm-long-sequence-gc'
        ),
        'melting_temperature_basis': 'ideal-complement-single-strand',
        'melting_temperature_reason': (
            'The complete primer contains degenerate bases; only the concrete 3-prime segment was evaluated.'
            if tail_length
            else None
        ),
        'melting_temperature_reason_details': primer_sequence_issue(sequence, 'sequence', 'thermodynamics')
        if tail_length
        else None,
        'concrete_3prime_ideal_complement': {
            'sequence': sequence[tail_length:],
            'primer_span': {'start': tail_length, 'end': len(sequence)},
            'melting_temperature': tm,
            'melting_temperature_method': (
                'primer3-oligotm-nearest-neighbor' if concrete_length <= 60 else 'primer3-oligotm-long-sequence-gc'
            ),
            'effective_settings': {**settings.model_dump(), 'max_nn_length': 60},
        }
        if tail_length
        else None,
        'implementation': thermodynamic_implementation(),
        'melting_temperature_effective_settings': {**settings.model_dump(), 'max_nn_length': 60},
        'gc_content': gc_content,
        'homodimer': homodimer,
        'hairpin': hairpin,
    }


@router.post('/primer_heterodimer', response_model=ThermodynamicResult)
def primer_heterodimer(
    sequence1: str = Body(..., description='First primer sequence'),
    sequence2: str = Body(..., description='Second primer sequence'),
    settings: PrimerDesignSettings = Body(description='Primer design settings.', default_factory=PrimerDesignSettings),
):
    """Get information about a primer pair"""

    require_primer_sequence(sequence1, 'sequence1', 'thermodynamics', iupac=True)
    require_primer_sequence(sequence2, 'sequence2', 'thermodynamics', iupac=True)
    return primer3_calc_heterodimer(sequence1, sequence2, settings)
