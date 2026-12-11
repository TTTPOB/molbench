from molbench_api.endpoints.endpoint_utils import products_response
from molbench_api.coordinate_dto import canonical_source
from molbench_api.schema_generated import MoleculeProductsResponse, Molecule
from molbench_api.molecule_adapter import molecule_from_record, molecule_to_dseqrecord
from molbench_api.dna_end_state import add_product_end_states
from fastapi import Query, HTTPException
from pydna.dseqrecord import Dseqrecord
from pydantic import Field
from typing import Annotated

from molbench_api.endpoints.endpoint_utils import format_products, parse_restriction_enzymes
from molbench_api.temp_functions import get_enzymes_from_source

from opencloning_linkml.datamodel import PolymeraseExtensionSource
from ..get_router import get_router
from ..coordinate_dto import RestrictionSource as RestrictionEnzymeDigestionSource, source_to_http

from molbench_api.runtime_locks import restriction_lock

router = get_router()


@router.post(
    '/restriction',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def restriction(
    source: canonical_source(RestrictionEnzymeDigestionSource),
    sequences: Annotated[list[Molecule], Field(min_length=1, max_length=1)],
    restriction_enzymes: Annotated[list[str], Query(default_factory=list)],
):
    source = source.to_pydna()
    completed_source = source if (source.left_edge is not None or source.right_edge is not None) else None
    # There should be 1 or 2 enzymes in the request if the source does not have cuts
    if completed_source is None:
        enzymes = parse_restriction_enzymes(restriction_enzymes)
        if len(enzymes) not in [1, 2]:
            raise HTTPException(422, 'There should be 1 or 2 restriction enzymes in the request.')
    else:
        if len(restriction_enzymes) != 0:
            raise HTTPException(422, 'There should be no restriction enzymes in the request if source is populated.')
        enzymes = parse_restriction_enzymes(get_enzymes_from_source(completed_source))

    seqr = molecule_to_dseqrecord(sequences[0], for_algorithm=True)

    with restriction_lock:
        cutsites = seqr.seq.get_cutsites(*enzymes)
    cutting_enzymes = set(e for _, e in cutsites if e is not None)
    enzymes_not_cutting = set(enzymes) - set(cutting_enzymes)
    if len(enzymes_not_cutting):
        raise HTTPException(400, 'These enzymes do not cut: ' + ', '.join(map(str, enzymes_not_cutting)))

    try:
        with restriction_lock:
            products = seqr.cut(*enzymes)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    result = format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        wrong_completed_source_error_message='Invalid restriction enzyme pair.',
    )
    result = add_product_end_states(result, sequences, 'restriction', sequences[0].id)
    result['sources'] = [source_to_http(value) for value in result['sources']]
    return result


@router.post(
    '/polymerase_extension',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def polymerase_extension(
    source: canonical_source(PolymeraseExtensionSource),
    sequences: Annotated[list[Molecule], Field(min_length=1, max_length=1)],
):
    """Return the sequence from a polymerase extension reaction"""

    dseq = molecule_to_dseqrecord(sequences[0], for_algorithm=True)

    if dseq.circular:
        raise HTTPException(400, 'The sequence must be linear.')

    if dseq.seq.ovhg == dseq.seq.watson_ovhg == 0:
        raise HTTPException(400, 'The sequence must have an overhang.')

    out_sequence = Dseqrecord(dseq.seq.fill_in(), features=dseq.features)

    losses = []
    result = products_response(
        [source],
        [
            molecule_from_record(
                out_sequence, output_name=source.output_name, algorithm_product=True, product_losses=losses
            )
        ],
        sequences,
        extra_losses=losses,
    )
    return add_product_end_states(result, sequences, 'polymerase_extension', sequences[0].id)
