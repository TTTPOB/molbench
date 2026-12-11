from molbench_api.endpoints.endpoint_utils import products_response
from molbench_api.coordinate_dto import canonical_source
from molbench_api.schema_generated import (
    MoleculeProductsResponse,
    Source as WireSource,
    SequenceReadResponse,
    SequenceExportRequest,
    SequenceExportResponse,
)
from molbench_api.molecule_adapter import export_molecule, molecule_from_record
from molbench_api.genbank_dialects import genbank_dialect
from fastapi import Body, Query, HTTPException, Response, UploadFile, File, Form, Request
from molbench_api.app_settings import settings
import json
import warnings
import asyncio
from starlette.concurrency import run_in_threadpool
from fastapi.responses import RedirectResponse
from Bio import BiopythonParserWarning
from typing import Annotated
from pydna.utils import location_boundaries
from ..pydantic_models import MoleculeCloningStrategy

from molbench_api.endpoints.endpoint_utils import format_products
from pydna.snapgene_history_parser import parse_snapgene_history, SnapgeneHistoryParserWarning

from ..get_router import get_router
from ..process_workers import run_cpu

from opencloning_linkml.datamodel import (
    AddgeneIdSource,
    WekWikGeneIdSource,
    BenchlingUrlSource,
    SnapGenePlasmidSource,
    EuroscarfSource,
    IGEMSource,
    GenomeCoordinatesSource,
    SequenceFileFormat,
    SEVASource,
    OpenDNACollectionsSource,
    NCBISequenceSource,
)
from pydna.opencloning_models import SequenceLocationStr
from ..coordinates import location_from_wire, parse_insdc, to_insdc, to_ncbi_interval
from ..dna_functions import (
    get_sequence_from_benchling_url,
    get_sequence_from_iGEM2024,
    get_sequence_from_openDNA_collections,
    request_from_addgene,
    request_from_snapgene,
    request_from_wekwikgene,
    read_sequence_bytes,
    get_sequence_from_euroscarf_url,
    get_seva_plasmid,
)
from .. import request_examples
from .. import ncbi_requests
from ..http_client import ConnectError, TimeoutException

from molbench_api.runtime_locks import restriction_lock, warning_capture_lock

router = get_router()


@router.post('/export_sequence', response_model=SequenceExportResponse, response_model_exclude_unset=True)
def export_sequence(request: SequenceExportRequest):
    if request.sequence is None:
        raise HTTPException(
            422, {"code": "MOLECULE_UNSUPPORTED_CONTENT", "message": "A canonical molecule is required"}
        )
    return export_molecule(request.sequence, request.format)


def _read_sequence_file_payload(raw, filename, sequence_file_format, circularize):
    try:
        with warnings.catch_warnings(record=True) as captured:
            records = read_sequence_bytes(raw, filename, sequence_file_format, circularize)
        messages = [str(w.message) for w in captured if w.category is not BiopythonParserWarning]
        for record in records:
            if not record.name or record.name == '<unknown name>':
                record.name = filename.rsplit('.', 1)[0]
        losses = []
        sequences = [molecule_from_record(record, file_import=True, import_losses=losses) for record in records]
        return {"sequences": sequences, "metadataLosses": losses}, messages
    except ValueError as cause:
        if hasattr(cause, 'code'):
            raise
        raise HTTPException(422, {"code": "SEQUENCE_FILE_PARSE_FAILED", "message": str(cause)}) from cause


@router.post('/read_sequence_file', response_model=SequenceReadResponse, response_model_exclude_unset=True)
async def read_sequence_file(
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    sequence_file_format: str | None = Query(None),
    circularize: bool = Query(False),
):
    raw = await file.read()
    reply = await run_cpu(
        request,
        'read_sequence_file',
        {
            'raw': raw,
            'filename': file.filename,
            'sequence_file_format': sequence_file_format,
            'circularize': circularize,
        },
    )
    if reply['warnings']:
        response.headers['x-warning'] = '; '.join(reply['warnings'])
    return reply['result']


def _read_from_file_payload(
    file_content, filename, sequence_file_format, index_in_file, circularize, output_name, selection
):
    if sequence_file_format is None:
        extension_dict = {
            'gbk': 'genbank',
            'gb': 'genbank',
            'ape': 'genbank',
            'dna': 'snapgene',
            'fasta': 'fasta',
            'embl': 'embl',
            'fa': 'fasta',
        }
        extension = filename.split('.')[-1].lower()
        if extension not in extension_dict:
            raise HTTPException(
                422,
                'We could not guess the format of the file from its extension. Please provide file_format as a query parameter.',
            )

        # We guess the file type from the extension
        sequence_file_format = SequenceFileFormat(extension_dict[extension])

    dseqs = list()
    warning_messages = list()

    try:
        # Capture warnings without converting to errors:
        with warnings.catch_warnings(record=True, category=UserWarning) as warnings_captured:
            dseqs = read_sequence_bytes(file_content, filename, sequence_file_format, circularize)

        # If there were warnings, add them to the response header
        warnings_captured = [w for w in warnings_captured if w.category is not BiopythonParserWarning]

        if warnings_captured:
            warning_messages = [str(w.message) for w in warnings_captured]

    except ValueError as e:
        raise HTTPException(422, f'Biopython cannot process this file: {e}.') from e

    if index_in_file is not None:
        if index_in_file >= len(dseqs):
            raise HTTPException(404, 'The index_in_file is out of range.')
        dseqs = [dseqs[index_in_file]]

    dialects = (
        [genbank_dialect(record) for record in dseqs] if sequence_file_format == SequenceFileFormat.genbank else None
    )
    sequence_coordinates = [None] * len(dseqs)
    if selection is not None:
        extracted_sequences = list()
        for record_index, dseq in enumerate(dseqs):
            try:
                location = location_from_wire({'span': selection}, len(dseq), dseq.circular)
                if len(location) == 0:
                    extracted_sequences.append(None)
                    continue
                sequence_coordinates[record_index] = SequenceLocationStr(to_insdc(location, len(dseq), dseq.circular))
                # TODO: We could use extract when this is addressed: https://github.com/biopython/biopython/issues/4989
                i, j = location_boundaries(location)
                extracted_sequence = dseq[i:j]
                # Only add the sequence if the interval is not out of bounds
                if len(extracted_sequence) == len(location):
                    extracted_sequences.append(extracted_sequence)
                else:
                    extracted_sequences.append(None)
            except Exception:
                extracted_sequences.append(None)
        dseqs = extracted_sequences

    # The common part
    parent_source = WireSource(
        id=0,
        type="UploadedFileSource",
        sequence_file_format=sequence_file_format,
        file_name=filename,
        circularize=circularize,
        coordinates=None,
    )

    # If coordinates are provided, we only keep the sequences compatible with those coordinates
    out_sources = list()
    out_sequences = list()
    losses = []
    for i in range(len(dseqs)):
        if dseqs[i] is None:
            continue
        new_source = parent_source.model_copy()
        if dialects is not None:
            new_source.sequence_file_dialect = dialects[i]
        new_source.coordinates = sequence_coordinates[i]
        new_source.index_in_file = index_in_file if index_in_file is not None else i
        out_sources.append(new_source.model_dump(exclude_unset=True))
        out_sequences.append(
            molecule_from_record(
                dseqs[i],
                output_name=output_name,
                file_import=True,
                import_losses=losses,
                report_sequence_id=new_source.id,
                omit_reference_locations=selection is not None,
            )
        )

    if len(out_sequences) == 0:
        raise HTTPException(422, 'Provided coordinates are incompatible with sequences in the file.')

    if len(out_sequences) < len(dseqs):
        warning_messages.append(
            'Some sequences were not extracted because they are incompatible with the provided coordinates.'
        )

    return products_response(out_sources, out_sequences, extra_losses=losses), warning_messages


# TODO limit the maximum size of submitted files
@router.post(
    '/read_from_file',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
    responses={
        200: {
            'description': 'The sequence was successfully parsed',
            'headers': {
                'x-warning': {
                    'description': 'A warning returned if the file can be read but is not in the expected format or if some sequences were not extracted because they are incompatible with the provided coordinates',
                    'schema': {'type': 'string'},
                },
            },
        },
        422: {
            'description': 'Biopython cannot process this file or provided coordinates are invalid.',
        },
        404: {
            'description': 'The index_in_file is out of range.',
        },
    },
)
async def read_from_file(
    response: Response,
    request: Request,
    file: UploadFile = File(...),
    sequence_file_format: SequenceFileFormat | None = Query(
        None,
        description='Format of the sequence file. Unless specified, it will be guessed from the extension',
    ),
    index_in_file: int | None = Query(
        None,
        description='The index of the sequence in the file for multi-sequence files',
    ),
    circularize: bool = Query(
        False,
        description='circularize the sequence read (for GenBank or Snapgene files, it will override the topology indicated in the file)',
    ),
    output_name: str | None = Query(
        None,
        description='Name of the output sequence',
    ),
    span: str | None = Form(
        None, description='JSON unrolled half-open Span {start,end}; omit to read each complete record.'
    ),
):
    """Return a json sequence from a sequence file"""
    form = await request.form()
    if 'span' in request.query_params or any(
        key in request.query_params or key in form for key in ('start', 'end', 'range', 'segments')
    ):
        raise HTTPException(422, {'code': 'COORDINATE_INVALID_AGENT_RANGE'})
    selection = None
    if span is not None:
        try:
            selection = json.loads(span)
        except json.JSONDecodeError as error:
            raise HTTPException(422, {'code': 'COORDINATE_INVALID_SPAN'}) from error
        if not isinstance(selection, dict) or set(selection) != {'start', 'end'}:
            raise HTTPException(422, {'code': 'COORDINATE_INVALID_SPAN'})

    file_content = await file.read()
    reply = await run_cpu(
        request,
        'read_from_file',
        {
            'file_content': file_content,
            'filename': file.filename,
            'sequence_file_format': sequence_file_format.value if sequence_file_format is not None else None,
            'index_in_file': index_in_file,
            'circularize': circularize,
            'output_name': output_name,
            'selection': selection,
        },
    )
    if reply['warnings']:
        response.headers['x-warning'] = '; '.join(reply['warnings'])
    return reply['result']


def _read_snapgene_history_payload(file_content, filename):
    with (
        warning_capture_lock,
        restriction_lock,
        warnings.catch_warnings(record=True, category=SnapgeneHistoryParserWarning) as warnings_captured,
    ):
        seqr = parse_snapgene_history(file_content, filename or 'file.dna')
    warning_messages = [str(w.message) for w in warnings_captured]
    return MoleculeCloningStrategy.from_records([seqr]), warning_messages


@router.post(
    '/read_snapgene_history',
    response_model_exclude_unset=True,
    response_model=MoleculeCloningStrategy,
    responses={
        200: {
            'description': 'The history was successfully parsed',
            'headers': {
                'x-warning': {
                    'description': 'A warning returned if some of the snapgene operations are not supported',
                    'schema': {'type': 'string'},
                },
            },
        },
    },
)
async def read_snapgene_history(response: Response, file: UploadFile = File(...)):
    file_content = await file.read()
    try:
        payload, warning_messages = await run_in_threadpool(
            _read_snapgene_history_payload, file_content, file.filename
        )
        if warning_messages:
            response.headers['x-warning'] = '; '.join(warning_messages)
        return payload
    except Exception as e:
        raise HTTPException(
            501, f'We could not read the history from the file, use the read_from_file endpoint instead: {e}'
        ) from e


def handle_repository_errors(exception: Exception, repository_name: str) -> None:
    """
    Centralized error handler for repository requests, to be called from an ``except`` block.
    Converts connection errors and timeouts to HTTPException with 504 status. Anything else is re-raised: HTTPExceptions
    are returned as-is, and unexpected errors end up as a generic 500 (logged once, with their stack).
    """
    if isinstance(exception, (ConnectError, TimeoutException)):
        raise HTTPException(504, f'Unable to connect to {repository_name}: {exception}')
    raise


# TODO: a bit inconsistent that here you don't put {source: {...}} in the request, but
# directly the object.


# Redirect to the right repository
@router.post(
    '/repository_id',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id(
    source: (
        canonical_source(AddgeneIdSource)
        | canonical_source(BenchlingUrlSource)
        | canonical_source(SnapGenePlasmidSource)
        | canonical_source(EuroscarfSource)
        | canonical_source(WekWikGeneIdSource)
        | canonical_source(SEVASource)
        | canonical_source(OpenDNACollectionsSource)
        | canonical_source(NCBISequenceSource)
    ),
):
    mapping_dict = {
        'AddgeneIdSource': 'addgene',
        'BenchlingUrlSource': 'benchling',
        'SnapGenePlasmidSource': 'snapgene',
        'EuroscarfSource': 'euroscarf',
        'WekWikGeneIdSource': 'wekwikgene',
        'SEVASource': 'seva',
        'OpenDNACollectionsSource': 'open_dna_collections',
        'NCBISequenceSource': 'genbank',
    }
    return RedirectResponse(f'/repository_id/{mapping_dict[source.type]}', status_code=307)


@router.post(
    '/repository_id/genbank',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_genbank(source: canonical_source(NCBISequenceSource)):
    try:
        # This request already fails if the sequence does not exist
        seq_length = await ncbi_requests.get_sequence_length_from_sequence_accession(source.repository_id)
        if seq_length > settings.external.ncbi_max_sequence_length:
            raise HTTPException(400, f'sequence is too long (max {settings.external.ncbi_max_sequence_length} bp)')
        seq = await ncbi_requests.get_genbank_sequence(source.repository_id)
    except Exception as exception:
        handle_repository_errors(exception, 'NCBI')

    return await run_in_threadpool(format_products, source.id, [seq], None, source.output_name, file_import=True)


@router.post(
    '/repository_id/addgene',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_addgene(source: canonical_source(AddgeneIdSource)):
    try:
        dseq = await request_from_addgene(source.repository_id)
    except Exception as exception:
        handle_repository_errors(exception, 'Addgene')

    return await run_in_threadpool(
        format_products,
        source.id,
        [dseq],
        source if source.sequence_file_url is not None else None,
        source.output_name,
        file_import=True,
        wrong_completed_source_error_message=f'''
        The provided source is not valid.
        We found the following:
          - repository_id: {dseq.source.repository_id}
          - sequence_file_url: {dseq.source.sequence_file_url}
          - addgene_sequence_type: {dseq.source.addgene_sequence_type}
        ''',
    )


@router.post(
    '/repository_id/wekwikgene',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_wekwikgene(source: canonical_source(WekWikGeneIdSource)):
    try:
        dseq = await request_from_wekwikgene(source.repository_id)
    except Exception as exception:
        handle_repository_errors(exception, 'WeKwikGene')
    return await run_in_threadpool(
        format_products,
        source.id,
        [dseq],
        source if source.sequence_file_url is not None else None,
        source.output_name,
        file_import=True,
        wrong_completed_source_error_message=f'''
        The provided source is not valid.
        We found the following:
          - repository_id: {dseq.source.repository_id}
          - sequence_file_url: {dseq.source.sequence_file_url}
        ''',
    )


@router.post(
    '/repository_id/benchling',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_benchling_url(
    source: Annotated[
        canonical_source(BenchlingUrlSource), Body(openapi_examples=request_examples.benchling_url_examples)
    ],
):
    try:
        dseq = await get_sequence_from_benchling_url(source.repository_id)
        return await run_in_threadpool(format_products, source.id, [dseq], None, source.output_name, file_import=True)
    except Exception as exception:
        handle_repository_errors(exception, 'Benchling')


@router.post(
    '/repository_id/snapgene',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_snapgene(
    source: Annotated[
        canonical_source(SnapGenePlasmidSource), Body(openapi_examples=request_examples.snapgene_plasmid_examples)
    ],
):
    try:
        plasmid_set, plasmid_name = source.repository_id.split('/')
        seq = await request_from_snapgene(plasmid_set, plasmid_name)
        return await run_in_threadpool(format_products, source.id, [seq], None, source.output_name, file_import=True)
    except Exception as exception:
        handle_repository_errors(exception, 'Snapgene')


@router.post(
    '/repository_id/euroscarf',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_euroscarf(source: canonical_source(EuroscarfSource)):
    """
    Return the sequence from a plasmid in Euroscarf. Sometimes plasmid files do not contain correct topology information
    (they indicate linear sequence instead of circular). We force them to be circular.
    """
    try:
        dseq = await get_sequence_from_euroscarf_url(source.repository_id)
        return await run_in_threadpool(format_products, source.id, [dseq], None, source.output_name, file_import=True)
    except Exception as exception:
        handle_repository_errors(exception, 'Euroscarf')


@router.post(
    '/repository_id/igem',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_igem(source: canonical_source(IGEMSource)):
    try:
        dseq = await get_sequence_from_iGEM2024(*source.repository_id.split('-'))
        return await run_in_threadpool(
            format_products,
            source.id,
            [dseq],
            source if source.sequence_file_url is not None else None,
            source.output_name,
            file_import=True,
            wrong_completed_source_error_message=f'''
            The provided source is not valid.
            We found the following:
              - repository_id: {source.repository_id}
              - sequence_file_url: {dseq.source.sequence_file_url}
            ''',
        )
    except Exception as exception:
        handle_repository_errors(exception, 'iGEM')


@router.post(
    '/repository_id/open_dna_collections',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_open_dna_collections(source: canonical_source(OpenDNACollectionsSource)):
    try:
        collection_name, plasmid_id = source.repository_id.split('/')
        dseq = await get_sequence_from_openDNA_collections(collection_name, plasmid_id)
        return await run_in_threadpool(
            format_products,
            source.id,
            [dseq],
            source if source.sequence_file_url is not None else None,
            source.output_name,
            file_import=True,
            wrong_completed_source_error_message=f'''
            The provided source is not valid.
            We found the following:
              - collection_name: {collection_name}
              - plasmid_id: {plasmid_id}
              - sequence_file_url: {dseq.source.sequence_file_url}
            ''',
        )
    except Exception as exception:
        handle_repository_errors(exception, 'OpenDNA Collections')


def _genome_products(source, seq):
    losses = []
    molecule = molecule_from_record(
        seq,
        output_name=source.output_name,
        file_import=True,
        import_losses=losses,
        report_sequence_id=source.id,
    )
    return products_response([source.model_copy()], [molecule], extra_losses=losses)


@router.post(
    '/genome_coordinates',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def genome_coordinates(
    source: Annotated[
        canonical_source(GenomeCoordinatesSource), Body(openapi_examples=request_examples.genome_region_examples)
    ],
):

    # Validate that coordinates make sense
    try:
        location = parse_insdc(source.coordinates)
        start, end, strand = to_ncbi_interval(location)
    except Exception as e:
        raise HTTPException(422, f'Invalid coordinates: {e}') from e

    if len(location) > settings.external.ncbi_max_sequence_length:
        raise HTTPException(400, f'sequence is too long (max {settings.external.ncbi_max_sequence_length} bp)')

    if source.locus_tag is not None and source.assembly_accession is None:
        raise HTTPException(422, 'assembly_accession is required if locus_tag is set')

    # Source includes a locus tag in annotated assembly
    async def validate_locus_task():
        if source.locus_tag is not None:
            return await ncbi_requests.validate_locus_tag(
                source.locus_tag,
                source.assembly_accession,
                source.gene_id,
                start,
                end,
                strand,
            )

    async def validate_assembly_task():
        if source.assembly_accession is not None:
            # We get the assembly accession (if it exists), and if the user provided one we validate it
            sequence_accessions = await ncbi_requests.get_sequence_accessions_from_assembly_accession(
                source.assembly_accession
            )
            if source.repository_id not in sequence_accessions:
                raise HTTPException(
                    400,
                    f'Sequence accession {source.repository_id} not contained in assembly accession {source.assembly_accession}, which contains accessions: {", ".join(sequence_accessions)}',
                )

    async def get_sequence_task():
        return await ncbi_requests.get_genbank_sequence(source.repository_id, start, end, strand)

    tasks = [validate_locus_task(), validate_assembly_task(), get_sequence_task()]

    try:
        gene_id, _, seq = await asyncio.gather(*tasks)
    except Exception as exception:
        handle_repository_errors(exception, 'NCBI')

    source.gene_id = gene_id

    # NCBI does not complain for coordinates that fall out of the sequence, so we have to check here
    if len(seq) != len(location):
        raise HTTPException(400, 'coordinates fall outside the sequence')

    return await run_in_threadpool(_genome_products, source, seq)


@router.post(
    '/repository_id/seva',
    response_model_exclude_unset=True,
    response_model=MoleculeProductsResponse,
)
async def get_from_repository_id_seva(source: canonical_source(SEVASource)):
    """
    Return the sequence from a plasmid in SEVA.
    """
    try:
        dseq = await get_seva_plasmid(source.repository_id)
    except Exception as exception:
        handle_repository_errors(exception, 'SEVA')

    return await run_in_threadpool(
        format_products,
        source.id,
        [dseq],
        source if source.sequence_file_url is not None else None,
        source.output_name,
        file_import=True,
        wrong_completed_source_error_message=f'''
        The provided source is not valid.
        We found the following:
          - repository_id: {dseq.source.repository_id}
          - sequence_file_url: {dseq.source.sequence_file_url}
        ''',
    )
