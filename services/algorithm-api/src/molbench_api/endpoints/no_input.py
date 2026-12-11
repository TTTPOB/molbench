from molbench_api.endpoints.endpoint_utils import products_response
from molbench_api.coordinate_dto import canonical_source
from molbench_api.schema_generated import MoleculeProductsResponse, Molecule
from molbench_api.molecule_adapter import molecule_from_record, molecule_to_dseqrecord, primer_to_record
from molbench_api.primers import Primer as PrimerModel
from molbench_api.dna_end_state import add_product_end_states
from fastapi import Query, HTTPException
from molbench_api.dna_functions import oligonucleotide_hybridization as _oligonucleotide_hybridization
from pydantic import Field
from typing import Annotated

from molbench_api.endpoints.endpoint_utils import format_products

from opencloning_linkml.datamodel import (
    ManuallyTypedSource,
    OligoHybridizationSource,
)

from .. import request_examples
from ..get_router import get_router

router = get_router()


@router.post(
    '/manually_typed',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def manually_typed(source: canonical_source(ManuallyTypedSource), sequence: Molecule):
    """Return the sequence from a manually typed sequence"""
    if not sequence.sequence:
        raise HTTPException(422, {"code": "MOLECULE_UNSUPPORTED_CONTENT", "message": "Enter a non-empty DNA sequence"})
    record = molecule_to_dseqrecord(sequence)
    return products_response([source], [molecule_from_record(record, output_name=source.output_name)])


@router.post(
    '/oligonucleotide_hybridization',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
    openapi_extra={
        'requestBody': {
            'content': {'application/json': {'examples': request_examples.oligonucleotide_hybridization_examples}}
        }
    },
)
def oligonucleotide_hybridization(
    source: canonical_source(OligoHybridizationSource),
    primers: Annotated[list[PrimerModel], Field(min_length=1, max_length=2)],
    minimal_annealing: int = Query(20, description='The minimal annealing length for each primer.'),
):

    if len(source.input):
        fwd_primer = next((p for p in primers if p.id == source.input[0].sequence), None)
        rvs_primer = next((p for p in primers if p.id == source.input[1].sequence), None)
    else:
        fwd_primer = primers[0]
        rvs_primer = primers[1] if len(primers) > 1 else fwd_primer

    if fwd_primer is None or rvs_primer is None:
        raise HTTPException(404, 'Invalid oligo id.')

    fwd_primer = primer_to_record(fwd_primer)
    rvs_primer = primer_to_record(rvs_primer)

    # If the overhang is provided, the minimal annealing is set from that
    if source.overhang_crick_3prime is not None:
        ovhg_watson = len(fwd_primer.seq) - len(rvs_primer.seq) + source.overhang_crick_3prime
        minimal_annealing = len(fwd_primer.seq)
        if source.overhang_crick_3prime < 0:
            minimal_annealing += source.overhang_crick_3prime
        if ovhg_watson > 0:
            minimal_annealing -= ovhg_watson

    try:
        dseqs = _oligonucleotide_hybridization(fwd_primer, rvs_primer, minimal_annealing)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    result = format_products(
        source.id,
        dseqs,
        source if source.overhang_crick_3prime is not None else None,
        source.output_name,
        no_products_error_message='No pair of annealing oligos was found. Try changing the annealing settings.',
        wrong_completed_source_error_message='The provided source is not valid.',
        inputs=primers,
    )
    return add_product_end_states(result, primers, 'oligonucleotide_hybridization')
