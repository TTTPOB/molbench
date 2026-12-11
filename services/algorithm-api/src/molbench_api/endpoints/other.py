from molbench_api.schema_generated import Molecule, EnzymeCatalog, AlignSangerResponse, VersionResponse
from molbench_api.molecule_adapter import molecule_to_dseqrecord
from fastapi import HTTPException, Request
from molbench_api.restriction_enzymes import ENZYME_CATALOG
from opencloning_linkml._version import __version__ as schema_version
from ..app_settings import settings

from ..dna_utils import align_sanger_traces
from ..get_router import get_router
from ..process_workers import run_cpu

from .._version import __version__ as backend_version


router = get_router()


def version_to_int(version: str | None) -> int | None:
    if version is None:
        return None
    try:
        version = version.replace('v', '')
        # Pad to 2 digits
        int_vals = [val.zfill(2) for val in version.split('.')]
        return int(''.join(int_vals))
    except ValueError:
        return None


@router.get('/version', response_model=VersionResponse)
async def get_version():
    opencloning_version = settings.algorithm_api.upstream_version
    return VersionResponse(
        backend_version=backend_version,
        schema_version=schema_version,
        opencloning_version=opencloning_version,
        opencloning_version_int=version_to_int(opencloning_version),
    )


@router.get('/restriction_enzyme_list', response_model=EnzymeCatalog)
async def get_restriction_enzyme_list():
    """Return the same names, recognition sites and cuts used for digestion."""
    return ENZYME_CATALOG


@router.post('/align_sanger', response_model=AlignSangerResponse)
async def align_sanger(
    request: Request,
    sequence: Molecule,
    traces: list[str],
):
    """Align a list of sanger traces to a sequence."""
    reply = await run_cpu(
        request, 'align_sanger', {'sequence': sequence.model_dump(mode='json', exclude_unset=True), 'traces': traces}
    )
    return reply['result']


def compute_sanger_alignment(sequence: Molecule, traces: list[str]):
    dseqr = molecule_to_dseqrecord(sequence, for_algorithm=True)
    try:
        return align_sanger_traces(dseqr, traces)
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))
