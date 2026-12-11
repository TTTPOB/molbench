from pydna.gateway import find_gateway_sites
from fastapi import Query

from molbench_api.schema_generated import GatewaySitesResponse, Molecule

from ..coordinates import canonical_location
from ..get_router import get_router
from ..molecule_adapter import molecule_to_dseqrecord

router = get_router()


@router.post('/annotation/get_gateway_sites', response_model=GatewaySitesResponse, response_model_exclude_unset=True)
def get_gateway_sites(sequence: Molecule, greedy: bool = Query(False)):
    """Enumerate the Gateway recombinase att sites present in a sequence."""
    dseqr = molecule_to_dseqrecord(sequence, for_algorithm=True)
    sites = find_gateway_sites(dseqr, greedy)
    matches = []
    for name, locations in sites.items():
        for location in locations:
            matches.append(
                {
                    'name': name,
                    'location': canonical_location(location, len(dseqr), dseqr.circular),
                    'strand': location.strand if location.strand in (1, -1) else 1,
                }
            )
    # Stable order: by the span start of the first part, then by site name.
    matches.sort(key=lambda match: (match['location']['parts'][0].get('span', {}).get('start', 0), match['name']))
    return GatewaySitesResponse(sites=matches)
