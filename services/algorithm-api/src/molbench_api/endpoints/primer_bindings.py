from molbench_api.schema_generated import (
    Molecule,
    PrimerBindingsResponse,
    PrimerBindingsBatchResponse,
    PRIMER_BINDING_DEFAULTS,
    Boundary,
    Span,
)
from molbench_api.molecule_adapter import molecule_to_dseqrecord
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..get_router import get_router
from ..coordinates import location_from_wire
from fastapi import HTTPException, Request
from ..process_workers import run_cpu
from ..primer3_functions import PrimerDesignSettings
from ..primer_bindings import primer_bindings

router = get_router()


class PrimerBindingOptions(BaseModel):
    model_config = ConfigDict(extra='forbid')

    sequence: Molecule
    minimum_3prime_match: Annotated[int, Field(strict=True, ge=1)] = PRIMER_BINDING_DEFAULTS['minimum3PrimeMatch']
    allow_isolated_mismatch: Annotated[bool, Field(strict=True)] = PRIMER_BINDING_DEFAULTS['allowIsolatedMismatch']
    minimum_5prime_match: Annotated[int, Field(strict=True, ge=1)] | None = PRIMER_BINDING_DEFAULTS[
        'minimum5PrimeMatch'
    ]
    min_tm: Annotated[float, Field(allow_inf_nan=False)] = PRIMER_BINDING_DEFAULTS['minTm']
    settings: PrimerDesignSettings = Field(default_factory=PrimerDesignSettings)

    @model_validator(mode='after')
    def validate_thermodynamic_conditions(self):
        values = self.settings.model_dump()
        if values['primer_dna_conc'] <= 0 or any(value < 0 for value in values.values()):
            raise ValueError('DNA concentration must be positive and ion concentrations nonnegative.')
        if values['primer_salt_monovalent'] == 0 and values['primer_salt_divalent'] <= values['primer_dntp_conc']:
            raise ValueError('Thermodynamic calculations require a positive effective salt concentration.')
        return self


class PrimerBindingsRequest(PrimerBindingOptions):
    primer: str


class TemplateSplice(BaseModel):
    model_config = ConfigDict(extra='forbid')
    span: Span | None = None
    boundary: Boundary | None = None
    insert: str

    @model_validator(mode='after')
    def validate_geometry(self):
        if (self.span is None) == (self.boundary is None):
            raise ValueError('COORDINATE_INVALID_AGENT_RANGE')
        return self


class IncrementalBindings(BaseModel):
    previous_sequence: str
    previous_results: list[PrimerBindingsResponse]
    circular: bool
    settings: PrimerDesignSettings
    splice: TemplateSplice


class PrimerBindingsBatchRequest(PrimerBindingOptions):
    primers: list[str]
    incremental: IncrementalBindings | None = None


def compute_primer_bindings_batch(request: PrimerBindingsBatchRequest):
    """Parse one current template and evaluate all requested physical oligos."""
    template = molecule_to_dseqrecord(request.sequence, for_algorithm=True)
    incremental = request.incremental
    previous = {}
    splice = None
    if incremental:
        edit = incremental.splice
        old = incremental.previous_sequence
        start = edit.span.start if edit.span is not None else edit.boundary.position
        end = edit.span.end if edit.span is not None else edit.boundary.position
        try:
            location_from_wire(
                {'span': edit.span.model_dump()}
                if edit.span is not None
                else {'boundary': edit.boundary.model_dump()},
                len(old),
                incremental.circular,
            )
        except ValueError as error:
            raise HTTPException(422, {'code': 'COORDINATE_INVALID_AGENT_RANGE'}) from error
        if (
            end <= len(old)
            and (old[:start] + edit.insert + old[end:]).upper() == str(template.seq).upper()
            and incremental.circular == template.circular
            and incremental.settings == request.settings
        ):
            splice = edit.model_dump(exclude_none=True)
            previous = {result.primer: result for result in incremental.previous_results}
    results = []
    for primer in request.primers:
        prior = previous.get(primer)
        if prior and (
            prior.algorithm.minimum_3prime_match != request.minimum_3prime_match
            or prior.algorithm.minimum_5prime_match != request.minimum_5prime_match
            or prior.algorithm.allow_isolated_mismatch != request.allow_isolated_mismatch
            or prior.algorithm.min_tm != request.min_tm
            or any(
                any(
                    candidate.thermodynamics.effective_settings.get(key) != value
                    for key, value in request.settings.model_dump().items()
                )
                for candidate in prior.candidates
            )
        ):
            prior = None
        results.append(
            primer_bindings(
                template,
                primer,
                request.sequence.id,
                request.minimum_3prime_match,
                request.allow_isolated_mismatch,
                request.minimum_5prime_match,
                request.min_tm,
                request.settings,
                prior,
                splice,
            )
        )
    return PrimerBindingsBatchResponse(results=results)


def compute_primer_bindings(request: PrimerBindingsRequest):
    """Find single-oligo duplexes with site-specific structure and Tm."""
    return primer_bindings(
        molecule_to_dseqrecord(request.sequence, for_algorithm=True),
        request.primer,
        request.sequence.id,
        request.minimum_3prime_match,
        request.allow_isolated_mismatch,
        request.minimum_5prime_match,
        request.min_tm,
        request.settings,
    )


# Generated nested models also carry sparse archive metadata; retain actual wire presence.
@router.post('/primer_bindings_batch', response_model=PrimerBindingsBatchResponse, response_model_exclude_unset=True)
async def get_primer_bindings_batch(request: PrimerBindingsBatchRequest, http_request: Request):
    reply = await run_cpu(http_request, 'primer_bindings_batch', request.model_dump(mode='json', exclude_unset=True))
    return reply['result']


@router.post('/primer_bindings', response_model=PrimerBindingsResponse, response_model_exclude_unset=True)
async def get_primer_bindings(request: PrimerBindingsRequest, http_request: Request):
    reply = await run_cpu(http_request, 'primer_bindings', request.model_dump(mode='json', exclude_unset=True))
    return reply['result']
