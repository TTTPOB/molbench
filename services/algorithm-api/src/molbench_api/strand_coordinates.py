"""Domain mirrors between oriented fragments/duplexes and stored forward coordinates."""

from .coordinates import location_from_span


def forward_base(position: int, length: int, strand: int = 1) -> int:
    position %= length
    return position if strand == 1 else length - 1 - position


def forward_boundary(position: int, length: int, reverse: bool, circular: bool) -> int:
    position = length - position if reverse else position
    return position % length if circular else position


def binding_span(start: int, span_length: int, length: int, strand: int) -> dict[str, int]:
    start = start % length if strand == 1 else (length - start - span_length) % length
    return {'start': start, 'end': start + span_length}


def binding_location(start: int, span_length: int, length: int, strand: int):
    return location_from_span(**binding_span(start, span_length, length, strand), length=length, circular=True)


def enclosing_span(base_positions: list[int]) -> dict[str, int]:
    return {'start': min(base_positions), 'end': max(base_positions) + 1}
