"""Project-owned IUPAC DNA primer contract and actionable operation limits."""

from Bio.Data.IUPACData import ambiguous_dna_values
from fastapi import HTTPException
from .schema_generated import Primer as CanonicalPrimer
from pydantic import field_validator, model_validator
from pydna.utils import concrete_3prime_length
from .schema_generated import EndChemistry

IUPAC_DNA = {base: frozenset(values) for base, values in ambiguous_dna_values.items() if base != 'X'}
IUPAC_UNION = {values: base for base, values in IUPAC_DNA.items()}
LIMITS = {
    'iupac_dna': 'Use only IUPAC DNA letters (ACGTRYSWKMBDHVN).',
    'pcr': 'The 3′ end that anneals to the template must be plain A, C, G or T. A 5′ tail may contain N or other IUPAC letters, which are kept in the product. Choose a primer with a concrete 3′ annealing part.',
    'crispr': 'Guide sequences must be plain A, C, G or T.',
    'thermodynamics': 'The primer part used for this calculation must be plain A, C, G or T.',
    'primer_bindings': 'Binding-site analysis needs primers made of plain A, C, G or T.',
}


def primer_sequence_issue(
    sequence: str,
    name: str,
    operation: str,
    *,
    iupac: bool = False,
    allow_empty: bool = False,
    position_offset: int = 0,
):
    allowed = IUPAC_DNA if iupac else 'ACGT'
    offending = [
        {'character': char, 'position': position_offset + index + 1}
        for index, char in enumerate(sequence)
        if char.upper() not in allowed
    ]
    if not offending and (sequence or allow_empty):
        return None
    limit = 'iupac_dna' if iupac else operation
    positions = (
        ', '.join(f"{item['character']!r} at position {item['position']}" for item in offending)
        or 'the sequence is empty'
    )
    return {
        'code': 'PRIMER_SEQUENCE_UNSUPPORTED',
        'primer': name,
        'operation': operation,
        'offending': offending,
        'empty': not sequence,
        'limit': limit,
        'message': f"Primer {name!r}: {positions}. {LIMITS[limit]}",
    }


def primer_annealing_issue(sequence: str, name: str, operation: str, minimum: int):
    """Validate DNA, then keep ambiguity outside the required concrete 3-prime run."""
    issue = primer_sequence_issue(sequence, name, operation, iupac=True)
    if issue:
        return issue
    concrete_length = concrete_3prime_length(sequence)
    if concrete_length == len(sequence) or concrete_length >= minimum:
        return None
    start = max(0, len(sequence) - minimum)
    issue = primer_sequence_issue(sequence[start:], name, operation, position_offset=start)
    issue.update(concrete_3prime_length=concrete_length, minimum_annealing=minimum)
    issue['message'] += f' The concrete 3-prime segment is {concrete_length} nt; at least {minimum} nt are required.'
    return issue


def require_primer_sequence(sequence: str, name: str, operation: str, **kwargs):
    issue = primer_sequence_issue(sequence, name, operation, **kwargs)
    if issue:
        raise HTTPException(422, detail=issue)


class Primer(CanonicalPrimer):
    sequence: str
    endChemistry: EndChemistry | None = None

    @field_validator('sequence')
    @classmethod
    def pattern_sequence(cls, value):
        # Replace the generated ACGT-only validator, not the installed package.
        return value

    @model_validator(mode='after')
    def validate_iupac(self):
        require_primer_sequence(self.sequence, self.name or str(self.id), 'primer_input', iupac=True)
        return self
