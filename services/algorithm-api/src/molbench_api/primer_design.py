from pydna.dseqrecord import Dseqrecord
from pydna.primer import Primer
from pydna.design import primer_design, assembly_fragments
from pydna.amplicon import Amplicon
from pydna.assembly2 import gibson_overlap
from Bio.Seq import reverse_complement
from Bio.Restriction.Restriction import RestrictionType
from Bio.SeqFeature import SimpleLocation
from Bio.Data.IUPACData import ambiguous_dna_values as _ambiguous_dna_values
from typing import Callable
from .primer3_functions import primer3_calc_tm, PrimerDesignSettings
from pydna.utils import location_boundaries, locations_overlap, create_location

ambiguous_dna_values = _ambiguous_dna_values.copy()
# Remove acgt
for base in 'ACGT':
    del ambiguous_dna_values[base]


def default_tm_func(sequence: str) -> float:
    return primer3_calc_tm(sequence, PrimerDesignSettings())


def homologous_recombination_primers(
    pcr_seq: Dseqrecord,
    pcr_loc,
    hr_seq: Dseqrecord,
    hr_loc,
    homology_length: int,
    minimal_hybridization_length: int,
    insert_forward: bool,
    target_tm: float,
    spacers: list[str] | None = None,
    tm_func: Callable[[str], float] = default_tm_func,
    estimate_function: Callable[[str], float] | None = None,
) -> tuple[Primer, Primer]:
    """Add homology arms to PCR primers for an HR insertion site.

    The insert fragment is amplified from pcr_seq with the shared primer_design helper, and each
    primer gains a homology arm taken from the HR target (hr_seq) flanking hr_loc: the forward
    primer carries the sequence upstream of hr_loc and the reverse primer the sequence
    downstream, reverse-complemented. Circular targets let the arms wrap around the origin.
    """

    fragment2amplify = pcr_loc.extract(pcr_seq)
    amplicon = primer_design(
        fragment2amplify,
        limit=minimal_hybridization_length,
        target_tm=target_tm,
        tm_func=tm_func,
        estimate_function=estimate_function,
    )

    if insert_forward:
        fwd_primer, rvs_primer = amplicon.primers()
    else:
        rvs_primer, fwd_primer = amplicon.primers()

    if fwd_primer is None or rvs_primer is None:
        raise ValueError('Primers could not be designed, try changing settings.')

    hr_loc_start, hr_loc_end = location_boundaries(hr_loc)
    fwd_homology_start = hr_loc_start - homology_length
    rvs_homology_end = hr_loc_end + homology_length

    if spacers is None:
        spacers = ['', '']

    if len(spacers) != 2:
        raise ValueError("The 'spacers' list must contain exactly two elements.")

    if not hr_seq.circular:
        if fwd_homology_start < 0:
            raise ValueError('Forward homology region is out of bounds.')
        if rvs_homology_end > len(hr_seq):
            raise ValueError('Reverse homology region is out of bounds.')

    if homology_length > len(hr_seq):
        raise ValueError('The homology length exceeds the length of the HR target.')

    fwd_arm = _arm_location(fwd_homology_start, hr_loc_start, len(hr_seq), hr_seq.circular)
    rvs_arm = _arm_location(hr_loc_end, rvs_homology_end, len(hr_seq), hr_seq.circular)

    if locations_overlap(fwd_arm, rvs_arm, len(hr_seq)):
        raise ValueError('Homology arms overlap.')

    fwd_homology = fwd_arm.extract(hr_seq)
    rvs_homology = rvs_arm.extract(hr_seq).reverse_complement()

    fwd_primer_seq = (str(fwd_homology.seq) + spacers[0]).lower() + str(fwd_primer.seq).upper()
    rvs_primer_seq = (str(rvs_homology.seq) + reverse_complement(spacers[1])).lower() + str(rvs_primer.seq).upper()

    return (
        Primer(fwd_primer_seq, name='fwd', footprint=len(fwd_primer.footprint)),
        Primer(rvs_primer_seq, name='rvs', footprint=len(rvs_primer.footprint)),
    )


def _arm_location(start: int, end: int, length: int, circular: bool):
    """Build an homology-arm half-open span, wrapping around a circular origin when needed."""
    if circular and (start < 0 or end > length) and end - start <= length:
        return create_location(start, end, length)
    return SimpleLocation(start, end)


def gibson_assembly_primers(
    templates: list[Dseqrecord],
    homology_length: int,
    minimal_hybridization_length: int,
    target_tm: float,
    circular: bool,
    spacers: list[str] | None = None,
    tm_func: Callable[[str], float] = default_tm_func,
    estimate_function: Callable[[str], float] | None = None,
    amplify_templates: list[bool] | None = None,
) -> list[Primer]:

    if amplify_templates is None:
        amplify_templates = [True] * len(templates)
    if len(amplify_templates) != len(templates):
        raise ValueError('The number of amplify_templates must be the same as the number of templates.')
    for prev, next in zip(amplify_templates[:-1], amplify_templates[1:]):
        if not prev and not next:
            raise ValueError('Two consecutive templates with amplify_templates=False are not allowed.')
    if circular and (not amplify_templates[-1] and not amplify_templates[0]):
        raise ValueError('Two consecutive templates with amplify_templates=False are not allowed.')

    if len(templates) == 1 and amplify_templates[0] is False:
        raise ValueError('amplify_templates cannot be False for a single template.')

    if spacers is not None and not circular:
        if spacers[0] != '' and not amplify_templates[0]:
            raise ValueError(
                'The first spacer must be empty if the first template is not amplified in linear assembly.'
            )
        if spacers[-1] != '' and not amplify_templates[-1]:
            raise ValueError('The last spacer must be empty if the last template is not amplified in linear assembly.')

    # For the function assembly_fragments, maxlink is the maximum length of a Dseqrecord to be considered a spacer.
    # It's important to check that the amplify_templates=False parts are not longer than maxlink, otherwise, they
    # would be considered as spacers. This is perhaps not ideal, as there could be a case, for now we just do it
    # like this.

    maxlink = minimal_hybridization_length * 2
    if spacers is not None:
        maxlink = max(len(spacer) for spacer in spacers)

    inputs: list[Amplicon | Dseqrecord] = list()
    for i, template in enumerate(templates):
        if amplify_templates[i]:
            inputs.append(
                primer_design(
                    template,
                    limit=minimal_hybridization_length,
                    target_tm=target_tm,
                    tm_func=tm_func,
                    estimate_function=estimate_function,
                )
            )
        else:
            if len(template) < maxlink:
                raise ValueError(
                    f'Template {template.name} ({len(template)} bps) is shorter than the longest spacer or 2x the minimal hybridization length.'
                )
            inputs.append(template)

    for i, amplicon in enumerate(inputs):
        if amplify_templates[i] is True and None in amplicon.primers():
            raise ValueError(f'Primers could not be designed for template {templates[i].name}, try changing settings.')

    if spacers is not None:
        spacers = [Dseqrecord(spacer) for spacer in spacers]
        inputs_withspacers = []
        # For linear assemblies, the first spacer is the first thing
        if not circular:
            inputs_withspacers.append(spacers.pop(0))
        for part in inputs:
            inputs_withspacers.append(part)
            inputs_withspacers.append(spacers.pop(0))
        inputs = inputs_withspacers
        # Maxlink is used to define what is a spacer or what is a template (see docs)
    inputs = [i for i in inputs if len(i) > 0]
    assembly_output: list[Amplicon] = assembly_fragments(
        inputs, overlap=homology_length, circular=circular, maxlink=maxlink
    )

    following = assembly_output[1:] + (assembly_output[:1] if circular else [])
    for index, (left, right) in enumerate(zip(assembly_output, following)):
        # A full mutual match cannot close a circle: it consumes the whole product.
        overlaps = gibson_overlap(left, right, limit=homology_length)
        if any(not (circular and size == len(left) == len(right)) for _, _, size in overlaps):
            continue
        # A valid overlap is now known to be shorter than requested. Bound the
        # diagnostic search to those terminal windows, not all 1-bp plasmid matches.
        left_window, right_window = left[-homology_length:], right[:homology_length]
        shorter = gibson_overlap(left_window, right_window, limit=1)
        available = max(
            (size for _, _, size in shorter if not (circular and size == len(left) == len(right))), default=0
        )
        if available < homology_length:
            raise ValueError(
                {
                    'code': 'PRIMER_HOMOLOGY_UNAVAILABLE',
                    'params': {
                        'requested': homology_length,
                        'available': available,
                        'left': templates[index].name,
                        'right': templates[(index + 1) % len(templates)].name,
                    },
                }
            )

    all_primers = list()
    for i, part in enumerate(assembly_output):
        all_primers.extend(list(part.primers() if amplify_templates[i] is True else [None, None]))

    for i in range(0, len(all_primers), 2):
        fwd, rvs = all_primers[i : i + 2]
        if fwd is None or rvs is None:
            continue
        template = templates[i // 2]
        template_name = template.name if template.name != 'name' else f'seq_{template.id}'
        fwd.name = f'{template_name}_fwd'
        rvs.name = f'{template_name}_rvs'

    return all_primers


def sanitize_enzyme_site(site: str) -> str:
    """
    Replaces any ambiguous bases with the first value of the ambiguous base from the Biopython IUPACData.
    """
    return ''.join(b if b not in ambiguous_dna_values else ambiguous_dna_values[b][0] for b in site)


def simple_pair_primers(
    template: Dseqrecord,
    minimal_hybridization_length: int,
    target_tm: float,
    left_enzyme: RestrictionType,
    right_enzyme: RestrictionType,
    filler_bases: str,
    spacers: list[str] | None = None,
    left_enzyme_inverted: bool = False,
    right_enzyme_inverted: bool = False,
    tm_func: Callable[[str], float] = default_tm_func,
    estimate_function: Callable[[str], float] | None = None,
) -> tuple[Primer, Primer]:
    """
    Design primers to amplify a DNA fragment, if left_enzyme or right_enzyme are set, the primers will be designed
    to include the restriction enzyme sites.
    """

    if spacers is None:
        spacers = ['', '']

    if len(spacers) != 2:
        raise ValueError("The 'spacers' list must contain exactly two elements.")

    amplicon = primer_design(
        template,
        limit=minimal_hybridization_length,
        target_tm=target_tm,
        tm_func=tm_func,
        estimate_function=estimate_function,
    )
    fwd_primer, rvs_primer = amplicon.primers()

    if fwd_primer is None or rvs_primer is None:
        raise ValueError('Primers could not be designed, try changing settings.')

    template_name = template.name if template.name != 'name' else f'seq_{template.id}'

    left_site = '' if left_enzyme is None else sanitize_enzyme_site(left_enzyme.site)
    right_site = '' if right_enzyme is None else sanitize_enzyme_site(right_enzyme.site)

    if left_enzyme_inverted:
        left_site = reverse_complement(left_site)
    if right_enzyme_inverted:
        right_site = reverse_complement(right_site)
    if left_enzyme is not None:
        left_site = filler_bases + left_site
    if right_enzyme is not None:
        right_site = filler_bases + right_site

    fwd_primer_seq = left_site + spacers[0] + fwd_primer.seq
    rvs_primer_seq = right_site + reverse_complement(spacers[1]) + rvs_primer.seq

    fwd_primer_name = f'{template_name}_{left_enzyme}_fwd' if left_enzyme is not None else f'{template_name}_fwd'
    rvs_primer_name = f'{template_name}_{right_enzyme}_rvs' if right_enzyme is not None else f'{template_name}_rvs'

    return (
        Primer(fwd_primer_seq, name=fwd_primer_name, footprint=len(fwd_primer.footprint)),
        Primer(rvs_primer_seq, name=rvs_primer_name, footprint=len(rvs_primer.footprint)),
    )


# Standard Invitrogen Gateway attB arms. Donor vectors pair donor attP1-attP5 arms
# with the matching attB arms; BP moves an attB-flanked insert into the donor.
GATEWAY_ATTB_SITES = {
    'attB1': 'ACAAGTTTGTACAAAAAAGCAGGCT',
    'attB2': 'ACCACTTTGTACAAGAAAGCTGGGT',
    'attB3': 'ACAACTTTGTATAATAAAGTTG',
    'attB4': 'ACAACTTTGTATAGAAAAGTTG',
    'attB5': 'ACAACTTTGTATACAAAAGTTG',
}
GATEWAY_SITE_NAMES = tuple(f'attB{index}' for index in range(1, 6))


def gateway_bp_primers(
    template: Dseqrecord,
    minimal_hybridization_length: int,
    target_tm: float,
    left_site: str,
    right_site: str,
    left_strand: int = 1,
    right_strand: int = -1,
    filler_bases: str = 'GGGG',
    spacers: list[str] | None = None,
    tm_func: Callable[[str], float] = default_tm_func,
    estimate_function: Callable[[str], float] | None = None,
) -> tuple[Primer, Primer]:
    """Amplify a Gateway insert and cap each end with an attB Gateway arm.

    The donor vector carries the matching attP arm on either strand; choosing each
    arm's orientation so the amplified top strand presents left_site on the left
    and the inverted right arm on the right lets the standard BP reaction work.
    """

    if spacers is None:
        spacers = ['', '']

    if len(spacers) != 2:
        raise ValueError("The 'spacers' list must contain exactly two elements.")
    for site in (left_site, right_site):
        if site not in GATEWAY_ATTB_SITES:
            raise ValueError(f'Unknown Gateway attB site {site!r}; choose one of {GATEWAY_SITE_NAMES}.')
    if left_strand not in (1, -1):
        raise ValueError('left_strand must be 1 or -1.')
    if right_strand not in (1, -1):
        raise ValueError('right_strand must be 1 or -1.')

    amplicon = primer_design(
        template,
        limit=minimal_hybridization_length,
        target_tm=target_tm,
        tm_func=tm_func,
        estimate_function=estimate_function,
    )
    fwd_primer, rvs_primer = amplicon.primers()

    if fwd_primer is None or rvs_primer is None:
        raise ValueError('Primers could not be designed, try changing settings.')

    template_name = template.name if template.name != 'name' else f'seq_{template.id}'

    # Present each requested arm at its end of the top strand, matched to the
    # donor attP arm orientation the chosen strand requires.
    left_site_seq = (
        GATEWAY_ATTB_SITES[left_site] if left_strand == 1 else reverse_complement(GATEWAY_ATTB_SITES[left_site])
    )
    right_site_seq = (
        GATEWAY_ATTB_SITES[right_site] if right_strand == -1 else reverse_complement(GATEWAY_ATTB_SITES[right_site])
    )

    fwd_primer_seq = filler_bases + left_site_seq + spacers[0] + str(fwd_primer.seq)
    rvs_primer_seq = filler_bases + right_site_seq + reverse_complement(spacers[1]) + str(rvs_primer.seq)

    fwd_primer_name = f'{template_name}_{left_site}_fwd'
    rvs_primer_name = f'{template_name}_{right_site}_rvs'

    return (
        Primer(fwd_primer_seq, name=fwd_primer_name, footprint=len(fwd_primer.footprint)),
        Primer(rvs_primer_seq, name=rvs_primer_name, footprint=len(rvs_primer.footprint)),
    )
