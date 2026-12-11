"""Physical end geometry; the browser's canonical edit adapter projects annotations."""

from typing import Annotated
from fastapi import Body, HTTPException
from pydantic import AfterValidator
from pydna.dseqrecord import Dseqrecord

from molbench_api.molecule_adapter import molecule_from_record, molecule_to_dseqrecord
from molbench_api.schema_generated import Molecule, DuplexEndsResponse, EndChemistry, TerminalEdit
from molbench_api.dna_end_state import chemistry_for, describe_duplex, edit_terminal_strand
from molbench_api.get_router import get_router

router = get_router()


@router.post('/duplex_ends', response_model=DuplexEndsResponse, response_model_exclude_unset=True)
def duplex_ends(sequence: Annotated[Molecule, Body(embed=True)]):
    record = molecule_to_dseqrecord(sequence)
    canonical = sequence.model_copy(update={"endChemistry": EndChemistry(**chemistry_for(sequence.id, [sequence]))})
    return {"sequence": canonical, "duplex": describe_duplex(record.seq), "metadataLosses": []}


def _validate_terminal_edit(edit: TerminalEdit) -> TerminalEdit:
    # Request rules retain their old defaults and required choices; fields come only from the schema.
    if edit.side is None or edit.strand is None:
        raise ValueError('Choose a physical side and strand.')
    if 'remove' not in edit.model_fields_set:
        edit.remove = 0
    elif edit.remove is None or edit.remove < 0:
        raise ValueError('Remove must be a nonnegative integer.')
    if 'insert' not in edit.model_fields_set:
        edit.insert = ''
    elif edit.insert is None:
        raise ValueError('Insert must be a DNA string.')
    return edit


@router.post('/edit_duplex_ends', response_model=DuplexEndsResponse, response_model_exclude_unset=True)
def edit_duplex_ends(
    sequence: Molecule, edit: Annotated[TerminalEdit, AfterValidator(_validate_terminal_edit)] | None = None
):
    record = molecule_to_dseqrecord(sequence)
    if record.circular:
        raise HTTPException(400, 'Circular DNA has no free physical ends.')
    try:
        out = edit_terminal_strand(record.seq, **edit.model_dump()) if edit else record.seq
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    # This endpoint returns geometry, not algorithm annotation products. The existing
    # shared browser edit adapter retains and projects the original annotations.
    product = Dseqrecord(out, name=record.name, id=record.id, description=record.description)
    return {
        "duplex": describe_duplex(out),
        "sequence": molecule_from_record(
            product, end_chemistry=EndChemistry(**chemistry_for(sequence.id, [sequence]))
        ),
        "metadataLosses": [],
    }
