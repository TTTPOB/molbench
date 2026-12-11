"""Explicit HTTP DTO boundary; third-party algorithm models retain their native fields."""

from functools import partial
from typing import Annotated

from pydantic import BeforeValidator, model_validator
from opencloning_linkml.datamodel import RestrictionEnzymeDigestionSource as NativeRestrictionSource
from .schema_generated import Boundary, Cut


def _source_values(value, model):
    if not isinstance(value, dict):
        return value
    # File convention metadata is not an algorithm input; rereading detects it again.
    value = {key: item for key, item in value.items() if key != "sequence_file_dialect"}
    fields = set(model.model_fields)
    fields.update(field.alias for field in model.model_fields.values() if field.alias is not None)
    foreign = set(value) - fields
    nonempty = sorted(key for key in foreign if value[key] is not None and value[key] != [])
    if nonempty:
        raise ValueError(
            f"Source {model.__name__} does not accept nonempty fields: {', '.join(nonempty)}; "
            "remove them or select the matching source type"
        )
    return {key: item for key, item in value.items() if key in fields}


def source_from_http(value, model):
    """Convert the universal wire bag at the existing algorithm-model boundary."""
    return model.model_validate(_source_values(value, model))


def canonical_source(model):
    """Keep operation-specific validators and reject nonempty foreign facts."""
    return Annotated[model, BeforeValidator(partial(_source_values, model=model))]


def cut_to_http(value: dict | None) -> dict | None:
    if value is None:
        return None
    return Cut(
        enzyme=value.get('enzyme', value.get('restriction_enzyme')),
        boundary=Boundary(position=value['cut_watson']),
        overhang=value['overhang'],
    ).model_dump()


def source_to_http(value: dict) -> dict:
    value = dict(value)
    for key in ('left_edge', 'right_edge'):
        if key in value:
            value[key] = cut_to_http(value[key])
    return value


class RestrictionSource(NativeRestrictionSource):
    left_edge: Cut | None = None
    right_edge: Cut | None = None

    @model_validator(mode='after')
    def validate_restriction_cuts(self):
        # Archive Cut fields may be absent; replaying a restriction requires complete cuts.
        for cut in (self.left_edge, self.right_edge):
            if cut is None:
                continue
            if cut.boundary is None or cut.overhang is None or 'enzyme' not in cut.model_fields_set:
                raise ValueError('Restriction cuts require enzyme, boundary and overhang.')
            if cut.boundary.position < 0:
                raise ValueError('COORDINATE_INVALID_AGENT_RANGE')
        return self

    def to_pydna(self) -> NativeRestrictionSource:
        value = self.model_dump()
        for key in ('left_edge', 'right_edge'):
            cut = value[key]
            if cut is not None:
                value[key] = {
                    'restriction_enzyme': cut['enzyme'],
                    'cut_watson': cut['boundary']['position'],
                    'overhang': cut['overhang'],
                }
        return NativeRestrictionSource.model_validate(value)
