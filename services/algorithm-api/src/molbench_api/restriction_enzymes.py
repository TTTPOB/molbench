"""The executing Biopython definitions, shared with every enzyme UI."""

from Bio import __version__ as biopython_version
from Bio.Restriction.Restriction_Dictionary import rest_dict
from .schema_generated import EnzymeCatalog, EnzymeCatalogSource, EnzymeCut, EnzymeDefinition


def enzyme_definition(name: str, data: dict) -> EnzymeDefinition:
    # Biopython's bottom offsets are relative to the recognition site's end.
    cuts = [
        EnzymeCut(top=top, bottom=len(data['site']) + bottom)
        for top, bottom in [(data['fst5'], data['fst3']), (data['scd5'], data['scd3'])]
        if top is not None and bottom is not None
    ]
    return EnzymeDefinition(
        name=name,
        site=data['site'],
        cuts=cuts,
        cutKnown=bool(cuts),
        commercial=bool(data['suppl']),
        supplierCount=len(set(data['suppl'])),
    )


ENZYMES_BY_NAME = {name: enzyme_definition(name, data) for name, data in rest_dict.items()}


ENZYME_CATALOG = EnzymeCatalog(
    source=EnzymeCatalogSource(name='Biopython', version=biopython_version),
    enzymes=sorted(ENZYMES_BY_NAME.values(), key=lambda enzyme: (not enzyme.commercial, enzyme.name)),
)
