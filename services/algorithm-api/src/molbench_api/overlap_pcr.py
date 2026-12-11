"""Outer-primer amplification of fusion candidates, using the existing PCR engine."""

from Bio.SeqFeature import Location
from fastapi import HTTPException
from opencloning_linkml.datamodel import OverlapExtensionPCRLigationSource as NativeOverlapSource
from pydna.assembly2 import pcr_assembly
from .molecule_adapter import primer_to_record

from .primers import primer_annealing_issue
from .schema_generated import OverlapPCRAmplification


class OverlapSource(NativeOverlapSource):
    forward_primer: int | None = None
    reverse_primer: int | None = None
    overlap_pcr: OverlapPCRAmplification | None = None


REASONS = {
    'primer_pair': 'Set both forward_primer and reverse_primer, or neither; primers must contain exactly those two primers.',
    'linear_only': 'Outer-primer amplification supports linear fusions only; set circular_only to false.',
    'terminal_binding': 'Each outer primer must anneal entirely within the first or last fragment; annealing across a junction is not supported.',
    'recorded_binding': 'The recorded fusion or primer-binding footprints no longer match the current inputs; recompute this step.',
}


def unsupported(reason):
    raise HTTPException(
        422,
        detail={
            'code': 'OVERLAP_PCR_UNSUPPORTED',
            'status': 'unsupported',
            'operation': 'overlap_pcr',
            'reason': reason,
            'message': REASONS[reason],
        },
    )


def outer_primers(source, primers, circular_only):
    """Resolve identities explicitly, never by the request array order."""
    ids = (source.forward_primer, source.reverse_primer)
    if ids == (None, None) and not primers and source.overlap_pcr is None:
        return None
    if None in ids or len(primers) != 2 or sorted(p.id for p in primers) != sorted(ids):
        unsupported('primer_pair')
    if circular_only or source.circular:
        unsupported('linear_only')
    by_id = {p.id: p for p in primers}
    return [by_id[value] for value in ids]


def amplify_fusions(fusions, primers, minimum, mismatches, recorded=None):
    """Keep every fusion/PCR combination whose footprints fit the terminal inputs.

    PCR may use the reverse strand of the fusion. In that case reverse the
    assembly order and its junction coordinates too, keeping the forward primer
    on the first fragment in the resulting source's assembly frame.
    """
    if recorded is not None:
        minimum = min(
            len(Location.fromstring(recorded.forward_binding)),
            len(Location.fromstring(recorded.reverse_binding)),
        )
        mismatches = 0
    for primer in primers:
        issue = primer_annealing_issue(primer.sequence, primer.name or str(primer.id), 'pcr', minimum)
        if issue:
            raise HTTPException(422, detail=issue)
    forward, reverse = [primer_to_record(p) for p in primers]
    products, bindings = [], []
    for fusion in fusions:
        if fusion.circular:
            continue
        for product in pcr_assembly(fusion, forward, reverse, limit=minimum, mismatches=mismatches):
            pcr_input = product.source.input
            # PCRAssembly also enumerates the swapped primer pair. The source's
            # explicit forward identity defines the output orientation here.
            if pcr_input[0].sequence.id != forward.id or pcr_input[-1].sequence.id != reverse.id:
                continue
            template = pcr_input[1]
            assembly = fusion.source.model_copy(deep=False)
            assembly.input = list(fusion.source.input)
            if template.reverse_complemented:
                assembly.input = [
                    item.model_copy(
                        update={
                            'reverse_complemented': not item.reverse_complemented,
                            'left_location': item.right_location._flip(len(item.sequence))
                            if item.right_location is not None
                            else None,
                            'right_location': item.left_location._flip(len(item.sequence))
                            if item.left_location is not None
                            else None,
                        }
                    )
                    for item in reversed(assembly.input)
                ]
            first, last = assembly.input[0], assembly.input[-1]
            forward_binding, reverse_binding = template.left_location, template.right_location
            # Linear fusion starts at the first input's origin and ends at the
            # last input's end, irrespective of trimmed internal homology.
            last_offset = len(fusion) - len(last.sequence)
            if not (
                0 <= int(forward_binding.start) < int(forward_binding.end) <= len(first.sequence)
                and last_offset <= int(reverse_binding.start) < int(reverse_binding.end) <= len(fusion)
            ):
                continue
            mapped = OverlapPCRAmplification(
                forward_binding=first.from_biopython_location(forward_binding),
                reverse_binding=last.from_biopython_location(reverse_binding - last_offset),
            )
            product.source = assembly
            products.append(product)
            bindings.append(mapped)
    return products, bindings
