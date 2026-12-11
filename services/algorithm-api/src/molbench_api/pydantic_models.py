from molbench_api.primers import Primer as PrimerModel
from pydantic import BaseModel, Field, field_validator

from ._version import __version__
from .coordinates import parse_insdc
from .schema_generated import Molecule, MetadataLoss

from pydna.opencloning_models import SequenceLocationStr

from opencloning_linkml.datamodel import (
    CloningStrategy as _CloningStrategy,
    ManuallyTypedSource as _ManuallyTypedSource,
)


class MoleculeCloningStrategy(_CloningStrategy):
    """A native history graph serialized directly to canonical molecules, never GenBank."""

    sequences: list[Molecule] = Field(default_factory=list)
    primers: list[PrimerModel] = Field(default_factory=list)
    backend_version: str = __version__
    metadataLosses: list[MetadataLoss] = Field(default_factory=list)

    @classmethod
    def from_records(cls, records):
        from pydna.dseqrecord import Dseqrecord
        from pydna.opencloning_models import get_id, id_mode
        from .molecule_adapter import molecule_from_record

        sequences, primers, sources, seen = [], [], [], set()

        def visit(record):
            identifier = get_id(record)
            if identifier in seen:
                return
            seen.add(identifier)
            if not isinstance(record, Dseqrecord):
                primers.append(PrimerModel(id=identifier, name=record.name, sequence=str(record.seq)))
                return
            molecule = molecule_from_record(record)
            molecule.id = identifier
            sequences.append(molecule)
            source = (
                record.source.to_pydantic_model(identifier)
                if record.source
                else _ManuallyTypedSource(id=identifier, input=[])
            )
            sources.append(source)
            for source_input in record.source.input if record.source else []:
                visit(source_input.sequence)

        with id_mode(use_python_internal_id=True):
            for record in records:
                visit(record)
        mappings = {identifier: index + 1 for index, identifier in enumerate(sorted(seen))}
        for item in (*sequences, *primers, *sources):
            item.id = mappings[item.id]
        for source in sources:
            for reference in source.input:
                reference.sequence = mappings[reference.sequence]
        return cls(sequences=sequences, primers=primers, sources=sources, metadataLosses=[])


class PrimerDesignQuery(BaseModel):
    model_config = {'arbitrary_types_allowed': True}
    sequence: Molecule
    location: SequenceLocationStr | None
    forward_orientation: bool = True

    @field_validator('location', mode='before')
    def parse_location(cls, v):
        if v is None:
            return None
        if not isinstance(v, str):
            raise ValueError('Location must be a string')
        parse_insdc(v)
        return SequenceLocationStr(v)
