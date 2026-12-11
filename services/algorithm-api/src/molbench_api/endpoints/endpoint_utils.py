from fastapi import HTTPException
from pydna.dseqrecord import Dseqrecord
from opencloning_linkml.datamodel import Source
from molbench_api.molecule_adapter import metadata_losses, molecule_from_record
from molbench_api.schema_generated import EndChemistry, Molecule
from molbench_api.dna_end_state import chemistry_for
from pydna.opencloning_models import id_mode
from molbench_api.restriction_enzymes import ENZYMES_BY_NAME
from Bio.Restriction.Restriction import RestrictionBatch


def products_response(sources, sequences, inputs=(), *, extra_losses=()):
    for source, molecule in zip(sources, sequences):
        molecule.id = source.get("id") if isinstance(source, dict) else source.id
        molecule.endChemistry = EndChemistry(**chemistry_for(molecule.id, [molecule]))
    return {
        "sources": [source if isinstance(source, dict) else source.model_dump(mode="json") for source in sources],
        "sequences": sequences,
        "metadataLosses": [*metadata_losses(inputs, sequences), *extra_losses],
    }


def format_products(
    source_id: int,
    products: list[Dseqrecord],
    completed_source: Source | None,
    output_name: str,
    no_products_error_message: str = 'No products were found.',
    wrong_completed_source_error_message: str = 'The provided assembly is not valid.',
    inputs: list[Molecule] | tuple = (),
    file_import: bool = False,
) -> dict:

    import_losses = []
    formatted_products = [
        molecule_from_record(
            p,
            output_name=output_name,
            algorithm_product=bool(inputs),
            file_import=file_import,
            import_losses=import_losses,
            product_losses=import_losses,
            report_sequence_id=source_id,
        )
        for p in products
    ]
    for p in formatted_products:
        p.id = source_id

    with id_mode(use_python_internal_id=False):
        formatted_sources = [p.source.to_pydantic_model(source_id).model_dump() for p in products]
        for source in formatted_sources:
            source['output_name'] = output_name

    if completed_source is not None:
        this_source_dict = completed_source.model_dump()
        for prod, source in zip(formatted_products, formatted_sources):
            if source == this_source_dict:
                return products_response([source], [prod], inputs, extra_losses=import_losses)
        raise HTTPException(400, wrong_completed_source_error_message)

    if len(products) == 0:
        raise HTTPException(400, no_products_error_message)

    return products_response(formatted_sources, formatted_products, inputs, extra_losses=import_losses)


def parse_restriction_enzymes(enzymes: list[str]) -> RestrictionBatch:
    names = [name for name in enzymes if name is not None]
    missing = [name for name in names if name not in ENZYMES_BY_NAME]
    if missing:
        raise HTTPException(404, '未收录：' + ', '.join(missing) + '；商品变体请选择基础酶名')
    unknown_cuts = [name for name in names if not ENZYMES_BY_NAME[name].cutKnown]
    if unknown_cuts:
        raise HTTPException(422, '该酶切点未收录，无法模拟酶切：' + ', '.join(unknown_cuts))
    return RestrictionBatch(first=names)
