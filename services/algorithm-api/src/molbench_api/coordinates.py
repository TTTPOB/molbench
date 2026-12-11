"""Wire adapters keep Biopython locations half-open, ordered and strand-aware."""

from Bio.SeqFeature import CompoundLocation, Location, SimpleLocation
from Bio.SeqIO.InsdcIO import _insdc_location_string


def _validate_part(start: int, end: int, length: int, circular: bool):
    if any(type(value) is not int for value in (start, end, length)):
        raise ValueError('COORDINATE_INVALID_SPAN')
    if length < 0 or (circular and length == 0):
        raise ValueError('Invalid sequence length')
    limit = start + length if circular else length
    if start == end:
        raise ValueError('COORDINATE_EMPTY_RANGE')
    if not 0 <= start < end <= limit or (circular and start >= length):
        raise ValueError('Invalid half-open span')


def location_from_span(start: int, end: int, length: int, circular: bool = False) -> Location:
    """Adapt an unrolled Span; equal endpoints remain empty, never a full turn."""
    _validate_part(start, end, length, circular)
    if end <= length:
        return SimpleLocation(start, end, strand=1)
    return CompoundLocation([SimpleLocation(start, length, strand=1), SimpleLocation(0, end - length, strand=1)])


def location_from_wire(value: dict, length: int, circular: bool = False) -> Location | None:
    keys = [key for key in ('span', 'location', 'boundary') if key in value]
    if len(keys) != 1 or any(key in value for key in ('start', 'end', 'position', 'segments', 'range', 'afterBase')):
        raise ValueError('COORDINATE_INVALID_AGENT_RANGE')
    if keys[0] == 'span':
        return location_from_span(**value['span'], length=length, circular=circular)
    if keys[0] == 'boundary':
        position = value['boundary']['position']
        if not 0 <= position <= length:
            raise ValueError('COORDINATE_INVALID_BOUNDARY')
        return SimpleLocation(position, position, strand=1)
    return native_location(value['location'], length, circular)


def canonical_location(location: Location | None, length: int, circular: bool = False, *, part_metadata=None) -> dict:
    value = {
        'operator': getattr(location, 'operator', 'join'),
        'parts': [
            (
                {'boundary': {'position': int(part.start)}}
                if len(part) == 0
                else {'span': {'start': int(part.start), 'end': int(part.end)}}
            )
            | {'strand': part.strand or 0}
            for part in (location.parts if location is not None else [])
        ],
    }
    for part, metadata in zip(value['parts'], part_metadata or []):
        part.update(metadata)
    return _normalize_location(value, length, circular)


def _same_metadata(left, right):
    if isinstance(left, bool) or isinstance(right, bool):
        return type(left) is type(right) and left == right
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(_same_metadata(left[key], right[key]) for key in left)
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(_same_metadata(a, b) for a, b in zip(left, right))
    return left == right


def _normalize_location(value: dict, length: int, circular: bool) -> dict:
    if value['operator'] == 'order' and any(part.get('span', {}).get('end', 0) > length for part in value['parts']):
        raise ValueError('COORDINATE_NON_CANONICAL_LOCATION')
    if not circular or value['operator'] != 'join':
        return value
    parts = []
    for part in value['parts']:
        previous = parts[-1] if parts else {}
        left, right = previous.get('span'), part.get('span')
        merged = None
        if (
            left
            and right
            and previous['strand'] == part['strand']
            and _same_metadata(
                {key: item for key, item in previous.items() if key != 'span'},
                {key: item for key, item in part.items() if key != 'span'},
            )
        ):
            if part['strand'] == -1 and left['start'] == 0 and right['end'] == length:
                merged = {'start': right['start'], 'end': length + left['end']}
            elif part['strand'] != -1 and left['end'] == length and right['start'] == 0:
                merged = {'start': left['start'], 'end': length + right['end']}
        if merged and merged['end'] - merged['start'] <= length:
            parts[-1] = {**previous, 'span': merged}
        else:
            parts.append(part)
    return {**value, 'parts': parts}


def native_location(value: dict, length: int, circular: bool = False) -> Location | None:
    if value.get('operator') not in ('join', 'order') or not isinstance(value.get('parts'), list):
        raise ValueError('COORDINATE_INVALID_LOCATION')
    parts = []
    for part in value['parts']:
        if (
            part.get('strand') not in (1, -1, 0)
            or ('span' in part) == ('boundary' in part)
            or any(key in part for key in ('start', 'end', 'position'))
        ):
            raise ValueError('COORDINATE_INVALID_LOCATION')
        parsed = location_from_wire({key: part[key] for key in ('span', 'boundary') if key in part}, length, circular)
        native_parts = list(parsed.parts)
        if part['strand'] == -1:
            native_parts.reverse()
        for native in native_parts:
            native.strand = part['strand']
            parts.append(native)
    if len(_normalize_location(value, length, circular)['parts']) != len(value['parts']):
        raise ValueError('COORDINATE_NON_CANONICAL_LOCATION')
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else CompoundLocation(parts, operator=value['operator'])


def insdc_from_canonical(value: dict, length: int, circular: bool = False) -> str:
    location = native_location(value, length, circular)
    if location is None or len(location) == 0 and any('span' in part for part in value['parts']):
        raise ValueError('COORDINATE_EMPTY_RANGE')
    if any(part['strand'] == 0 for part in value['parts']):
        raise ValueError('COORDINATE_UNKNOWN_STRAND')
    return to_insdc(location, length, circular)


def parse_insdc(value: str, length: int | None = None, circular: bool = False) -> Location:
    """Use the mature INSDC parser, including join/complement and between-base sites."""
    location = Location.fromstring(value, length, circular=circular)
    if length is not None:
        for part in location.parts:
            start, end = int(part.start), int(part.end)
            # A Boundary may be N even on a circle; do not alias it to zero.
            if start == end:
                if not 0 <= start <= length:
                    raise ValueError('Invalid between-base boundary')
            else:
                _validate_part(start, end, length, False)
    return location


def to_ncbi_interval(location: Location) -> tuple[int, int, int | None]:
    """NCBI EUtils uses 1-based inclusive intervals rather than half-open spans."""
    return int(location.start) + 1, int(location.end), location.strand


def to_insdc(location: Location, length: int | None = None, circular: bool = False) -> str:
    """Biopython formats native locations; circular terminal Boundaries use N^1."""
    value = _insdc_location_string(location, length if circular else None)
    parse_insdc(value, length, circular)
    return value
