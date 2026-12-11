from molbench_api.coordinate_dto import canonical_source
from molbench_api.overlap_pcr import OverlapSource, outer_primers, amplify_fusions, unsupported
from molbench_api.schema_generated import MoleculeProductsResponse, Molecule
from molbench_api.molecule_adapter import molecule_to_dseqrecord, primer_to_record
from molbench_api.primers import Primer as PrimerModel, require_primer_sequence, primer_annealing_issue
from molbench_api.dna_end_state import add_product_end_states
from fastapi import Query, HTTPException, Response
from typing import Union
import copy
import json
import warnings
from pydna.dseqrecord import Dseqrecord
from pydna.primer import Primer as PydnaPrimer
from pydantic import Field
from typing import Annotated
from molbench_api.endpoints.endpoint_utils import format_products, parse_restriction_enzymes
from molbench_api.temp_functions import is_assembly_complete, minimal_assembly_overlap


from opencloning_linkml.datamodel import (
    CRISPRSource,
    CreLoxRecombinationSource,
    PCRSource,
    LigationSource,
    GibsonAssemblySource,
    InFusionSource,
    InVivoAssemblySource,
    OverlapExtensionPCRLigationSource,
    HomologousRecombinationSource,
    RestrictionAndLigationSource,
    GatewaySource,
    RecombinaseSource,
)

from pydna.assembly2 import (
    PartialDigestFilteredWarning,
    pcr_assembly as _pcr_assembly,
    ligation_assembly as _ligation_assembly,
    gibson_assembly as _gibson_assembly,
    in_fusion_assembly as _in_fusion_assembly,
    in_vivo_assembly as _in_vivo_assembly,
    fusion_pcr_assembly as _fusion_pcr_assembly,
    restriction_ligation_assembly as _restriction_ligation_assembly,
    homologous_recombination_integration as _homologous_recombination_integration,
    gateway_assembly as _gateway_assembly,
    crispr_integration as _crispr_integration,
    cre_lox_integration as _cre_lox_integration,
    cre_lox_excision_or_inversion as _cre_lox_excision_or_inversion,
    recombinase_integration as _recombinase_integration,
    recombinase_excision_or_inversion as _recombinase_excision_or_inversion,
    recombinase_assembly as _recombinase_assembly,
)
from pydna.cre_lox import annotate_loxP_sites

from pydna.gateway import annotate_gateway_sites
from pydna.recombinase import RecombinaseCollection, Recombinase
from ..get_router import get_router

from molbench_api.runtime_locks import restriction_lock, warning_capture_lock

router = get_router()


@router.post(
    '/crispr',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def crispr(
    source: canonical_source(CRISPRSource),
    guides: Annotated[list[PrimerModel], Field(min_length=1)],
    sequences: Annotated[list[Molecule], Field(min_length=2, max_length=2)],
    minimal_homology: int = Query(40, description='The minimum homology between the template and the insert.', ge=5),
):
    """Return the sequence after performing CRISPR editing by Homology directed repair
    TODO: Support repair through NHEJ
    TODO: Check support for circular DNA targets
    """
    for guide in guides:
        require_primer_sequence(guide.sequence, guide.name or str(guide.id), 'crispr')
    template, insert = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    guides = [PydnaPrimer(guide.sequence, id=str(guide.id), name=guide.name) for guide in guides]

    completed_source = source if is_assembly_complete(source) else None
    if completed_source is not None:
        minimal_homology = minimal_assembly_overlap(source)

    try:
        products = _crispr_integration(template, [insert], guides, minimal_homology)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message=f'No suitable products produced with provided primers and {minimal_homology} bps of homology',
    )


@router.post(
    '/ligation',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def ligation(
    source: canonical_source(LigationSource),
    sequences: Annotated[list[Molecule], Field(min_length=1)],
    blunt: bool = Query(False, description='Use blunt ligation as well as sticky ends.'),
    allow_partial_overlap: bool = Query(False, description='Allow for partially overlapping sticky ends.'),
    circular_only: bool = Query(False, description='Only return circular assemblies.'),
):

    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]

    # If the assembly is known, the blunt parameter is ignored, and we set the algorithm type from the assembly
    # (blunt ligations have locations of length zero)
    # Also, we allow partial overlap to be more permissive
    completed_source = source if is_assembly_complete(source) else None
    if completed_source:
        blunt = minimal_assembly_overlap(source) == 0
        allow_partial_overlap = True
    try:
        products = _ligation_assembly(
            fragments, allow_blunt=blunt, allow_partial_overlap=allow_partial_overlap, circular_only=circular_only
        )
    except ValueError as e:
        raise HTTPException(400, *e.args)

    result = format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message='No ligations were found.',
    )
    return add_product_end_states(
        result, sequences, 'ligation', templates={seq.id: fragment for seq, fragment in zip(sequences, fragments)}
    )


@router.post(
    '/pcr',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def pcr(
    source: canonical_source(PCRSource),
    sequences: Annotated[list[Molecule], Field(min_length=1, max_length=1)],
    primers: Annotated[list[PrimerModel], Field(min_length=2, max_length=2)],
    minimal_annealing: int = Query(
        14,
        description='The minimal amount of bases that must match between the primer and the sequence, excluding mismatches.',
    ),
    allowed_mismatches: int = Query(0, description='The number of mismatches allowed'),
):

    pydna_sequences = [molecule_to_dseqrecord(s, for_algorithm=True) for s in sequences]
    pydna_primers = [primer_to_record(p) for p in primers]

    # TODO: This may have to be re-written if we allow mismatches
    # If an assembly is provided, we ignore minimal_annealing
    # What happens if annealing is zero? That would mean
    # mismatch in the 3' of the primer, which maybe should
    # not be allowed.
    completed_source = source if is_assembly_complete(source) else None
    if completed_source is not None:
        minimal_annealing = minimal_assembly_overlap(source)
        # Only the ones that match are included in the output assembly
        # location, so the submitted assembly should be returned without
        # allowed mistmatches
        # TODO: tests for this
        allowed_mismatches = 0

    # This is only a necessary condition; pydna determines the actual footprint.
    # A non-annealing 5-prime tail must not be reported as an unsupported binding base.
    for primer in primers:
        issue = primer_annealing_issue(primer.sequence, primer.name or str(primer.id), 'pcr', minimal_annealing)
        if issue:
            raise HTTPException(422, detail=issue)

    try:
        products: list[Dseqrecord] = _pcr_assembly(
            pydna_sequences[0],
            pydna_primers[0],
            pydna_primers[1],
            limit=minimal_annealing,
            mismatches=allowed_mismatches,
            add_primer_features=source.add_primer_features,
        )
    except ValueError as e:
        # This catches the too many assemblies error
        raise HTTPException(400, *e.args)

    if source.add_primer_features:
        for product in products:
            # pydna appends exactly these two build-written footprints. Do not give
            # an inherited annotation a physical identity just because its window matches.
            for feature, primer in zip(product.features[-2:], primers):
                feature._molbench_primer_id = primer.id

    result = format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=[*sequences, *primers],
        no_products_error_message='No pair of annealing primers was found. Try changing the annealing settings.',
    )
    if source.add_primer_features:
        for molecule in result['sequences']:
            annotations = molecule.primers
            retained = annotations[:-2]
            for binding in annotations[-2:]:
                # The annealing-only and full-oligo windows can differ by a 5-prime
                # tail while describing the same extension event. Its identity is
                # the library primer, strand and 3-prime boundary, not overlap/name.
                # Keep inherited metadata; do not collapse distinct binding sites.
                def same_event(item, binding=binding):
                    if item.primerId != binding.primerId:
                        return False
                    if item.location == binding.location:
                        return True
                    if len(item.location.parts) != 1 or len(binding.location.parts) != 1:
                        return False
                    old, new = item.location.parts[0], binding.location.parts[0]
                    if old.span is None or new.span is None or old.strand != new.strand:
                        return False
                    if new.strand == 1:
                        return old.span.end == new.span.end
                    if new.strand == -1:
                        return old.span.start == new.span.start
                    return False

                inherited = next((item for item in retained if same_event(item)), None)
                if inherited is None:
                    retained.append(binding)
                elif inherited.location != binding.location:
                    # Preserve opaque metadata while recording this product's full oligo footprint.
                    inherited.location = binding.location.model_copy(deep=True)
            molecule.primers = retained
    return add_product_end_states(result, [*sequences, *primers], 'pcr')


@router.post(
    '/homologous_recombination',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def homologous_recombination(
    source: canonical_source(HomologousRecombinationSource),
    sequences: Annotated[list[Molecule], Field(min_length=2, max_length=2)],
    minimal_homology: int = Query(40, description='The minimum homology between the template and the insert.', ge=5),
):

    template, insert = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]

    # If an assembly is provided, we ignore minimal_homology
    completed_source = source if is_assembly_complete(source) else None
    if completed_source is not None:
        minimal_homology = minimal_assembly_overlap(source)

    try:
        if template.circular:
            products = _in_vivo_assembly([template, insert], minimal_homology, circular_only=True)
        else:
            products = _homologous_recombination_integration(template, [insert], minimal_homology)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message=f'No homologous recombination with at least {minimal_homology} bps of homology was found.',
    )


@router.post(
    '/gibson_assembly',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def gibson_assembly(
    sequences: Annotated[list[Molecule], Field(min_length=1)],
    source: Union[
        canonical_source(GibsonAssemblySource),
        canonical_source(OverlapSource),
        canonical_source(InFusionSource),
        canonical_source(InVivoAssemblySource),
    ],
    primers: list[PrimerModel] | None = None,
    minimal_annealing: int = Query(14, ge=1),
    allowed_mismatches: int = Query(0, ge=0),
    minimal_homology: int = Query(
        40, description='The minimum homology between consecutive fragments in the assembly.', ge=5
    ),
    circular_only: bool = Query(False, description='Only return circular assemblies.'),
):

    primers = primers or []
    selected_primers = outer_primers(source, primers, circular_only) if isinstance(source, OverlapSource) else None
    if primers and not isinstance(source, OverlapSource):
        unsupported('primer_pair')
    if isinstance(source, OverlapSource) and selected_primers is None:
        # Preserve the original pure-fusion request, result and replay model.
        source = OverlapExtensionPCRLigationSource.model_validate(
            source.model_dump(exclude={'forward_primer', 'reverse_primer', 'overlap_pcr'})
        )
    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    completed_source = source if is_assembly_complete(source) else None
    if completed_source:
        minimal_homology = minimal_assembly_overlap(completed_source)

    function2use = None
    if isinstance(source, GibsonAssemblySource):
        function2use = _gibson_assembly
    elif isinstance(source, OverlapExtensionPCRLigationSource):
        function2use = _fusion_pcr_assembly
    elif isinstance(source, InFusionSource):
        function2use = _in_fusion_assembly
    else:
        function2use = _in_vivo_assembly

    try:
        products = function2use(fragments, minimal_homology, circular_only)
        if selected_primers is not None:
            products, bindings = amplify_fusions(
                products,
                selected_primers,
                minimal_annealing,
                allowed_mismatches,
                source.overlap_pcr if completed_source is not None else None,
            )
    except ValueError as e:
        raise HTTPException(400, *e.args)

    if selected_primers is not None:
        if not products:
            unsupported('recorded_binding' if completed_source is not None else 'terminal_binding')
        result = format_products(source.id, products, None, source.output_name, inputs=[*sequences, *primers])
        for item, binding in zip(result['sources'], bindings):
            item.update(
                forward_primer=source.forward_primer,
                reverse_primer=source.reverse_primer,
                overlap_pcr=binding.model_dump(),
            )
        if completed_source is not None:
            expected = completed_source.model_dump()
            for item, molecule in zip(result['sources'], result['sequences']):
                if item == expected:
                    result['sources'], result['sequences'] = [item], [molecule]
                    return add_product_end_states(result, [*sequences, *primers], 'overlap_pcr')
            unsupported('recorded_binding')
        return add_product_end_states(result, [*sequences, *primers], 'overlap_pcr')

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message=f'No {"circular " if circular_only else ""}assembly with at least {minimal_homology} bps of homology was found.',
    )


@router.post(
    '/restriction_and_ligation',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
    summary='Restriction and ligation in a single step. Can also be used for Golden Gate assembly.',
    responses={
        200: {
            'description': 'Restriction and ligation completed successfully',
            'headers': {
                'x-warning-details': {
                    'description': 'JSON array of structured diagnostics: "partial_digest_filtered" '
                    'with "count" and integer "materialIds".',
                    'schema': {'type': 'string'},
                },
            },
        },
        400: {
            'description': 'Restriction and ligation failed',
            'headers': {
                'x-warning-details': {
                    'description': 'JSON array of structured diagnostics: "partial_digest_filtered" '
                    'with "count" and integer "materialIds".',
                    'schema': {'type': 'string'},
                },
            },
        },
    },
)
def restriction_and_ligation(
    response: Response,
    source: canonical_source(RestrictionAndLigationSource),
    sequences: Annotated[list[Molecule], Field(min_length=1)],
    circular_only: bool = Query(False, description='Only return circular assemblies.'),
    sort_by_recognition_sites: bool = Query(
        False,
        description='''
        Sort the products by the number of recognition sites from the first enzyme.
        This is useful for Golden Gate assembly, where you tipically want the product that lost
        the Type IIS recognition site.
        ''',
    ),
):

    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    enzymes = parse_restriction_enzymes(source.restriction_enzymes)
    completed_source = source if is_assembly_complete(source) else None

    try:
        with warning_capture_lock, restriction_lock, warnings.catch_warnings(record=True) as warnings_captured:
            warnings.simplefilter('always', PartialDigestFilteredWarning)
            products = _restriction_ligation_assembly(fragments, enzymes, circular_only=circular_only)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    details = []
    for captured in warnings_captured:
        diagnostic = captured.message
        if isinstance(diagnostic, PartialDigestFilteredWarning):
            details.append(
                {
                    'code': 'partial_digest_filtered',
                    'count': diagnostic.count,
                    'materialIds': [int(value) for value in diagnostic.material_ids],
                }
            )
        else:
            # Unrelated Python diagnostics remain visible to the service operator.
            warnings.warn(diagnostic, stacklevel=2)
    warning_details = json.dumps(details, ensure_ascii=True) if details else None
    if warning_details is not None:
        response.headers['x-warning-details'] = warning_details

    if len(enzymes) > 0 and sort_by_recognition_sites:
        enzyme = parse_restriction_enzymes([source.restriction_enzymes[0]])
        with restriction_lock:
            products.sort(key=lambda x: len(x.seq.get_cutsites(enzyme)))

    try:
        result = format_products(
            source.id,
            products,
            completed_source,
            source.output_name,
            inputs=sequences,
            no_products_error_message=f'No compatible restriction-ligation was found with {", ".join(source.restriction_enzymes)}.',
        )
        return add_product_end_states(
            result,
            sequences,
            'restriction_and_ligation',
            templates={seq.id: fragment for seq, fragment in zip(sequences, fragments)},
            restriction_enzymes=enzymes,
        )
    # We want to include the header in the response, even if raising an HTTPException
    except HTTPException as exc:
        if warning_details is not None:
            exc.headers = {**(exc.headers or {}), 'x-warning-details': warning_details}
        raise


@router.post(
    '/gateway',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def gateway(
    source: canonical_source(GatewaySource),
    sequences: Annotated[list[Molecule], Field(min_length=1)],
    circular_only: bool = Query(False, description='Only return circular assemblies.'),
    only_multi_site: bool = Query(
        False, description='Only return assemblies where more than one site per sequence recombined.'
    ),
):

    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    completed_source = source if is_assembly_complete(source) else None

    try:
        products = _gateway_assembly(fragments, source.reaction_type, source.greedy, circular_only, only_multi_site)
    except ValueError as e:
        raise HTTPException(400, *e.args)

    products = [annotate_gateway_sites(p, source.greedy) for p in products]

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message=None,  # Already handled by the _gateway_assembly function
    )


@router.post(
    '/cre_lox_recombination',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def cre_lox_recombination(
    source: canonical_source(CreLoxRecombinationSource), sequences: Annotated[list[Molecule], Field(min_length=1)]
):
    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    completed_source = source if is_assembly_complete(source) else None

    if len(fragments) == 1:
        products = _cre_lox_excision_or_inversion(fragments[0])
    else:
        products = []
        if not fragments[0].circular:
            products.extend(_cre_lox_integration(fragments[0], fragments[1:]))
        if not fragments[1].circular:
            products.extend(_cre_lox_integration(fragments[1], fragments[:1]))

    products = [annotate_loxP_sites(p) for p in products]

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message='No compatible Cre/Lox recombination was found.',
    )


@router.post(
    '/recombinase',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
def recombinase(
    source: canonical_source(RecombinaseSource),
    sequences: Annotated[list[Molecule], Field(min_length=1)],
    reverse_recombinase: bool = Query(False, description='Whether to use the reverse reaction of the recombinase.'),
    input_contains_genome: bool = Query(
        True, description='Whether one of the input sequences represents a genome sequence.'
    ),
):
    fragments = [molecule_to_dseqrecord(seq, for_algorithm=True) for seq in sequences]
    completed_source = source if is_assembly_complete(source) else None
    try:
        collection = RecombinaseCollection([Recombinase(**r.model_dump()) for r in source.recombinases])
    except ValueError as e:
        raise HTTPException(422, *e.args)

    reverse_collection = copy.deepcopy(collection)
    reverse_collection.recombinases.extend([r.get_reverse_recombinase() for r in reverse_collection.recombinases])
    if reverse_recombinase:
        collection = reverse_collection

    products = []
    if input_contains_genome:
        if not any(not f.circular for f in fragments):
            raise HTTPException(400, 'If input_contains_genome is True, there must be at least one linear fragment.')
        if len(fragments) == 1:
            products = _recombinase_excision_or_inversion(fragments[0], collection)
        else:
            linear_fragment_indexes = [i for i, f in enumerate(fragments) if not f.circular]
            for i in linear_fragment_indexes:
                inputs_without_linear_fragment = fragments[:i] + fragments[i + 1 :]
                products.extend(_recombinase_integration(fragments[i], inputs_without_linear_fragment, collection))
    else:
        products = _recombinase_assembly(fragments, collection)

    products = [reverse_collection.annotate(p) for p in products]

    return format_products(
        source.id,
        products,
        completed_source,
        source.output_name,
        inputs=sequences,
        no_products_error_message='No compatible reaction was found with the provided recombinases.',
    )
