"""Persistent CPU workers exchange canonical DTO dictionaries, never pydna objects."""

import asyncio
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager
from multiprocessing import get_context
import signal

from fastapi import HTTPException, Request
from pydantic import TypeAdapter

from .app_settings import settings
from .molecule_adapter import MoleculeConversionError
from .schema_generated import AlignSangerResponse, Molecule, MoleculeProductsResponse, SequenceReadResponse


def initialize_worker():
    # The API owns normal shutdown; the executor must still be able to terminate a broken pool.
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    # Load the actual compute paths before accepting requests, not on the first user action.
    from .endpoints import external_import, other, primer_bindings  # noqa: F401


def worker_ready():
    return None


@asynccontextmanager
async def request_workers(app):
    pool = ProcessPoolExecutor(
        max_workers=settings.algorithm_api.cpu_workers,
        mp_context=get_context('spawn'),
        initializer=initialize_worker,
    )
    app.state.cpu_pool = pool
    try:
        loop = asyncio.get_running_loop()
        await asyncio.gather(
            *(loop.run_in_executor(pool, worker_ready) for _ in range(settings.algorithm_api.cpu_workers))
        )
        yield
    finally:
        # Wait for actual computations before releasing workers and their pipes.
        await asyncio.to_thread(pool.shutdown, wait=True, cancel_futures=True)
        del app.state.cpu_pool


def execute_cpu(operation: str, arguments: dict) -> dict:
    from .endpoints.external_import import _read_from_file_payload, _read_sequence_file_payload
    from .endpoints.other import compute_sanger_alignment
    from .endpoints.primer_bindings import (
        PrimerBindingsRequest,
        PrimerBindingsBatchRequest,
        compute_primer_bindings,
        compute_primer_bindings_batch,
    )

    try:
        if operation == 'primer_bindings':
            result = compute_primer_bindings(PrimerBindingsRequest.model_validate(arguments))
            return {'result': result.model_dump(mode='json', exclude_unset=True)}
        if operation == 'primer_bindings_batch':
            result = compute_primer_bindings_batch(PrimerBindingsBatchRequest.model_validate(arguments))
            return {'result': result.model_dump(mode='json', exclude_unset=True)}
        if operation == 'align_sanger':
            result = compute_sanger_alignment(Molecule.model_validate(arguments['sequence']), arguments['traces'])
            return {'result': TypeAdapter(AlignSangerResponse).dump_python(result, mode='json')}
        if operation == 'read_sequence_file':
            payload, messages = _read_sequence_file_payload(**arguments)
            model = SequenceReadResponse.model_validate(payload)
        elif operation == 'read_from_file':
            payload, messages = _read_from_file_payload(**arguments)
            model = MoleculeProductsResponse.model_validate(payload)
        else:
            raise ValueError(f'Unknown CPU operation: {operation}')
        return {'result': model.model_dump(mode='json', exclude_unset=True), 'warnings': messages}
    except HTTPException as error:
        # HTTPException is not reliably pickleable; preserve its public response instead.
        return {'error': {'status_code': error.status_code, 'detail': error.detail, 'headers': error.headers}}
    except MoleculeConversionError as error:
        return {
            'error': {
                'status_code': 422,
                'detail': {
                    'code': error.code,
                    'message': str(error),
                    **({'params': error.params} if error.params is not None else {}),
                },
            }
        }


async def run_cpu(request: Request, operation: str, arguments: dict) -> dict:
    reply = await asyncio.get_running_loop().run_in_executor(
        request.app.state.cpu_pool, execute_cpu, operation, arguments
    )
    if 'error' in reply:
        raise HTTPException(**reply['error'])
    return reply
