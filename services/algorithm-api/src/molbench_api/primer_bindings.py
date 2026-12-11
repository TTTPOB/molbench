"""Seeded, anchored primer searches and site-local thermodynamic duplexes."""

from dataclasses import dataclass, replace
from importlib.metadata import version
import re

from Bio.Align import PairwiseAligner, substitution_matrices
from Bio.Seq import Seq
from pydna.dseqrecord import Dseqrecord
import regex

from .primer3_functions import PrimerDesignSettings, thermodynamic_implementation
from .primer_duplex import calculate_duplex
from .schema_generated import (
    BindingAlgorithm,
    BindingCandidate,
    BindingDiscovery,
    Duplex,
    DuplexColumn,
    Location,
    LocationPart,
    PrimerBindingsResponse,
    Span,
    TerminalMatch,
    Thermodynamics,
)
from .primers import primer_annealing_issue
from pydna.utils import concrete_3prime_length
from .strand_coordinates import binding_span, enclosing_span, forward_base


_BINDING_ALGORITHM_VERSION = '; '.join(
    f'{package}={version(package)}' for package in ('primer3-py', 'biopython', 'regex')
)


@dataclass(frozen=True)
class Discovery:
    start: int
    end: int
    primer_start: int
    primer_end: int
    seed_start: int
    seed_end: int
    route: str


def _extension_aligner() -> PairwiseAligner:
    """Score unknown template bases neutrally, never as confirmed matches."""
    aligner = PairwiseAligner()
    aligner.mode = 'global'
    aligner.match_score = 2
    aligner.mismatch_score = -3
    aligner.open_gap_score = -5
    aligner.extend_gap_score = -1
    aligner.open_left_insertion_score = aligner.extend_left_insertion_score = 0
    aligner.open_left_deletion_score = aligner.extend_left_deletion_score = 0
    alphabet = 'ACGTNRYSWKMBDHV'
    scores = substitution_matrices.Array(alphabet, dims=2)
    for a in alphabet:
        for b in alphabet:
            scores[a, b] = 0 if a not in 'ACGT' or b not in 'ACGT' else 2 if a == b else -3
    aligner.substitution_matrix = scores
    return aligner


def _extension(primer: str, template: str) -> tuple[int, int]:
    """Align prefixes with a fixed right boundary and free left overhangs."""
    if not primer or not template:
        return len(primer), len(template)
    coordinates = _extension_aligner().align(primer, template)[0].coordinates
    for index in range(coordinates.shape[1] - 1):
        if coordinates[0, index + 1] > coordinates[0, index] and coordinates[1, index + 1] > coordinates[1, index]:
            return int(coordinates[0, index]), int(coordinates[1, index])
    return len(primer), len(template)


def _discover(
    subject: str,
    primer: str,
    size: int,
    circular: bool,
    seed_length: int,
    route: str,
    mismatches: bool,
    seed_ranges=None,
):
    if len(primer) < seed_length or size < seed_length:
        return
    seed = primer[-seed_length:] if route == '3prime' else primer[:seed_length]
    pattern = '(' + seed + '){s<=' + str(int(mismatches)) + '}'

    def matches():
        for left, right in seed_ranges if seed_ranges is not None else [(0, len(subject))]:
            offset = size if circular and seed_ranges is not None else 0
            left, right = left + offset, right + offset
            for match in regex.finditer(pattern, subject[left : right + seed_length - 1], overlapped=True):
                start, end = match.span()
                if left + start < right:
                    yield left + start, left + end

    for start, end in matches():
        # Unknown bases cannot seed, even through the isolated-substitution option.
        if any(base not in 'ACGT' for base in subject[start:end]):
            continue
        if circular:
            if not size <= start < 2 * size:
                continue
        elif end > size:
            continue
        # Discovery may accommodate ordinary bulges; thermodynamics receives
        # the resulting aligned span, never this larger extension search window.
        available = len(primer) - seed_length + 30
        if circular:
            available = min(available, size - seed_length)
        if route == '3prime':
            offset = max(0, start - available)
            upstream = subject[offset:start]
            primer_start, template_start = _extension(primer[:-seed_length], upstream)
            yield Discovery(offset + template_start, end, primer_start, len(primer), start, end, route)
        else:
            downstream = subject[end : min(len(subject), end + available)]
            p_start, t_start = _extension(primer[seed_length:][::-1], downstream[::-1])
            yield Discovery(start, end + len(downstream) - t_start, 0, len(primer) - p_start, start, end, route)


def _ambiguous_columns(primer: str, subject: str, start: int, end: int, discovery: Discovery, strand: int, size: int):
    """Preserve the discovery anchor and report sequence geometry, not an NN structure."""
    seed_length = discovery.seed_end - discovery.seed_start
    primer_seed = len(primer) - seed_length if discovery.route == '3prime' else 0

    def align(p, t, reverse=False):
        if not p or not t:
            return p + '-' * len(t), '-' * len(p) + t
        alignment = _extension_aligner().align(p[::-1] if reverse else p, t[::-1] if reverse else t)[0]
        rows = alignment[0], alignment[1]
        return tuple(row[::-1] for row in rows) if reverse else rows

    left = align(primer[:primer_seed], subject[start : discovery.seed_start])
    seed = primer[primer_seed : primer_seed + seed_length], subject[discovery.seed_start : discovery.seed_end]
    right = align(primer[primer_seed + seed_length :], subject[discovery.seed_end : end], reverse=True)
    primer_row, template_row = (''.join(part[index] for part in (left, seed, right)) for index in (0, 1))
    columns = []
    primer_index, template_index = 0, start
    for p, t in zip(primer_row, template_row):
        has_primer, has_template = p != '-', t != '-'
        paired = has_primer and has_template and t in 'ACGT' and p == t
        if has_template and t not in 'ACGT':
            state = 'ambiguous'
        elif paired:
            state = 'match'
        elif has_primer and has_template:
            state = 'mismatch'
        else:
            state = 'primer_bulge' if has_primer else 'template_bulge'
        columns.append(
            {
                'primer_index': primer_index if has_primer else None,
                'template_position': (forward_base(template_index, size, strand) if has_template else None),
                'primer_base': p if has_primer else None,
                'template_base': str(Seq(t).complement()) if has_template else None,
                'paired': paired,
                'state': state,
            }
        )
        primer_index += has_primer
        template_index += has_template
    paired_indices = [i for i, column in enumerate(columns) if column['paired']]
    if paired_indices:
        for i, column in enumerate(columns):
            if (i < paired_indices[0] or i > paired_indices[-1]) and column['state'].endswith('bulge'):
                column['state'] = 'unpaired'
    return columns


def _template_location(start: int, length: int, size: int, strand: int) -> Location:
    return Location(
        operator='join', parts=[LocationPart(span=Span(**binding_span(start, length, size, strand)), strand=strand)]
    )


def _three_prime(columns: list[dict], primer_length: int) -> TerminalMatch:
    by_index = {column['primer_index']: column for column in columns if column['primer_index'] is not None}
    run = 0
    terminal_column = next(
        (index for index, column in enumerate(columns) if column['primer_index'] == primer_length - 1), None
    )
    if terminal_column is not None:
        # A template bulge interrupts a contiguous terminal paired run too.
        for column in reversed(columns[: terminal_column + 1]):
            if not column['paired']:
                break
            run += 1
    paired_indices = [index for index, column in by_index.items() if column['paired']]
    last_paired = max(paired_indices) if paired_indices else -1
    unpaired = [
        index for index in range(last_paired + 1, primer_length) if index in by_index and not by_index[index]['paired']
    ]
    terminal = by_index.get(primer_length - 1)
    return TerminalMatch(
        paired_run_length=run,
        unpaired_indices=unpaired,
        terminal_mismatch=bool(terminal and terminal['state'] == 'mismatch'),
    )


def _oriented_discovery(candidate, size):
    span = candidate.discovery.templateLocation.parts[0].span
    length = span.end - span.start
    start = span.start if candidate.strand == 1 else (size - span.end) % size
    return start, length


def _candidate_anchor(candidate, size, minimum_3prime_match):
    start, length = _oriented_discovery(candidate, size)
    return (start + length - minimum_3prime_match) % size if candidate.discovery.route == '3prime' else start


def _edit_windows(size, position, count, radius, circular):
    def windows(p):
        ranges = [(max(0, p - radius), min(size, p + count + radius + 1))]
        if circular and p - radius < 0:
            ranges.append((max(0, size + p - radius), size))
        if circular and p + count + radius + 1 > size:
            ranges.append((0, min(size, p + count + radius + 1 - size)))
        merged = []
        for a, b in sorted(ranges):
            if merged and a <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
            elif a < b:
                merged.append((a, b))
        return merged

    return {1: windows(position), -1: windows(size - position - count)}


def _shift_candidate(candidate, splice):
    candidate = candidate.model_copy(deep=True)
    span = splice.get('span')
    start = span['start'] if span is not None else splice['boundary']['position']
    end = span['end'] if span is not None else start
    delta = len(splice['insert']) - (end - start)

    def move(value):
        return value + delta if value >= end else value

    for location in (candidate.templateLocation, candidate.discovery.templateLocation):
        for part in location.parts:
            part.span.start, part.span.end = move(part.span.start), move(part.span.end)
    for column in candidate.duplex.columns:
        if column.template_position is not None:
            column.template_position = move(column.template_position)
    return candidate


def primer_bindings(
    template: Dseqrecord,
    primer: str,
    template_sequence_id: int,
    minimum_3prime_match: int,
    allow_isolated_mismatch: bool,
    minimum_5prime_match: int | None,
    min_tm: float,
    settings: PrimerDesignSettings,
    previous: PrimerBindingsResponse | None = None,
    splice: dict | None = None,
) -> PrimerBindingsResponse:
    """Search both strands, distinguishing NN structures from unknown-base geometry."""
    result = PrimerBindingsResponse(
        status='nohit',
        primer=primer,
        template_sequence_id=template_sequence_id,
        template_overhangs=[template.seq.ovhg, template.seq.watson_ovhg],
        coordinate_convention='0-based-half-open',
        reason=None,
        reason_details=None,
        algorithm=BindingAlgorithm(
            name='seeded-semiglobal-primer3-duplex',
            version=_BINDING_ALGORITHM_VERSION,
            implementation=thermodynamic_implementation(),
            minimum_3prime_match=minimum_3prime_match,
            allow_isolated_mismatch=allow_isolated_mismatch,
            minimum_5prime_match=minimum_5prime_match,
            min_tm=min_tm,
            limitations=[
                'Seeded discovery is not an exhaustive enumeration of all theoretical duplexes.',
                'Anchored semiglobal extension uses match 2, substitution -3, ambiguous template base 0, gap-open -5 and gap-extension -1; no total substitution budget.',
                'Ambiguous template bases cannot seed; extension may cross them, reported as ambiguous and never paired.',
                'A window containing ambiguous template bases has semiglobal geometry only: thermodynamics and the min_tm decision are unavailable.',
                'A discovered span plus at most one real neighboring base per side is evaluated by Primer3; full oligos are retained.',
                'DNA NN single-structure/two-state estimates are not multistate melting curves or experimental guarantees.',
                'Compiled input limits and maximum enumerated loop length are recorded in implementation capabilities; complete inputs are never clipped.',
                'Outer-row bases are unpaired; opposed substitutions and loops are not asserted to be hydrogen-bonded base pairs.',
                'A predicted duplex or a 3-prime mismatch is not a PCR success or failure prediction.',
                'Coordinates always refer to the forward template, including reverse-strand and origin-spanning sites.',
                'Only the actual Crick (+1) or Watson (-1) strand is searched; absent overhang complements are never synthesized.',
                'Site thermodynamics evaluates primer binding to an isolated physical template strand, not accessibility or competition with its intact duplex.',
            ],
        ),
        candidates=[],
    )
    bases = str(template.seq).upper()
    issue = primer_annealing_issue(primer, 'primer', 'primer_bindings', minimum_3prime_match)
    if issue:
        result.status = 'unsupported'
        result.reason = issue['message']
        result.reason_details = issue
        return result
    if not re.fullmatch('[ACGTNRYSWKMBDHV]+', bases):
        result.status = 'unsupported'
        result.reason = 'Template must contain only IUPAC DNA bases; non-DNA characters are unsupported and the original input has not been cleaned.'
        return result
    tail_length = len(primer) - concrete_3prime_length(primer)
    oligo = primer[tail_length:].upper()
    size = len(bases)
    candidates = []
    effective = settings.model_dump()
    local = (
        previous is not None
        and splice is not None
        and previous.status != 'unsupported'
        and previous.template_overhangs == result.template_overhangs
    )
    if local:
        span = splice.get('span')
        start = span['start'] if span is not None else splice['boundary']['position']
        count = span['end'] - span['start'] if span is not None else 0
        old_size = size - len(splice['insert']) + count
        radius = len(oligo) + 31  # Discovery permits 30 extra bulge bases plus NN neighbors.
        old_windows = _edit_windows(old_size, start, count, radius, template.circular)
        new_windows = _edit_windows(size, start, len(splice['insert']), radius, template.circular)
        for candidate in previous.candidates:
            anchor = _candidate_anchor(candidate, old_size, minimum_3prime_match)
            if not any(a <= anchor < b for a, b in old_windows[candidate.strand]):
                candidates.append(_shift_candidate(candidate, splice))
    left_watson, left_crick = template.seq.left_end_position()
    right_watson, right_crick = template.seq.right_end_position()
    for strand, oriented in ((1, bases), (-1, str(Seq(bases).reverse_complement()))):
        # The +1 primer binds Crick; the -1 primer binds Watson. Both map to
        # union-forward coordinates without adding a missing complementary end.
        bound_start, bound_end = (
            (left_crick, right_crick) if strand == 1 else (size - right_watson, size - left_watson)
        )
        subject = oriented * 3 if template.circular else oriented
        search_subject = subject if template.circular else subject[bound_start:bound_end]
        search_size = size if template.circular else len(search_subject)
        seed_ranges = new_windows[strand] if local else None
        if seed_ranges is not None and not template.circular:
            seed_ranges = [
                (max(a, bound_start) - bound_start, min(b, bound_end) - bound_start)
                for a, b in seed_ranges
                if max(a, bound_start) < min(b, bound_end)
            ]
        discoveries = []
        for route, seed_length in [('3prime', minimum_3prime_match), ('5prime', minimum_5prime_match)]:
            if seed_length is None:
                continue
            discoveries.extend(
                _discover(
                    search_subject,
                    oligo,
                    search_size,
                    template.circular,
                    seed_length,
                    route,
                    allow_isolated_mismatch,
                    seed_ranges,
                )
            )
        if bound_start:
            discoveries = [
                replace(
                    d,
                    start=d.start + bound_start,
                    end=d.end + bound_start,
                    seed_start=d.seed_start + bound_start,
                    seed_end=d.seed_end + bound_start,
                )
                for d in discoveries
            ]
        seen_windows = set()
        for discovery in discoveries:
            span_length = discovery.end - discovery.start
            if span_length <= 0:
                continue
            context_capacity = max(0, size - span_length) if template.circular else 2
            before = min(1, discovery.start - bound_start, context_capacity)
            after = min(
                1, (len(subject) if template.circular else bound_end) - discovery.end, context_capacity - before
            )
            start, end = discovery.start - before, discovery.end + after
            window_key = (start, end, discovery.route, discovery.seed_start, discovery.seed_end)
            if window_key in seen_windows:
                continue
            seen_windows.add(window_key)
            columns, raw, thermo = calculate_duplex(oligo, subject[start:end], start, strand, size, effective)
            ambiguous = any(base not in 'ACGT' for base in subject[start:end])
            if ambiguous:
                columns = _ambiguous_columns(oligo, subject, start, end, discovery, strand, size)
            if thermo['status'] == 'calculated' and thermo['tm_c'] < min_tm:
                continue
            evidence = BindingDiscovery(
                route=discovery.route,
                templateLocation=_template_location(discovery.start, span_length, size, strand),
                primerSpan=Span(start=discovery.primer_start, end=discovery.primer_end),
            )
            paired = [index for index, column in enumerate(columns) if column['paired']]
            ranges = Location(operator='join', parts=[])
            primerSpan = None
            limitation = thermo['reason']
            if paired:
                core = columns[paired[0] : paired[-1] + 1]
                positions = [column['template_position'] for column in core if column['template_position'] is not None]
                primer_positions = [column['primer_index'] for column in core if column['primer_index'] is not None]
                primerSpan = Span(**enclosing_span(primer_positions))
                oriented_start = forward_base(positions[0], size, strand)
                ranges = _template_location(oriented_start, len(positions), size, strand)
                # A stronger nearby duplex must not silently replace the seed's site.
                seed_primer_start = (
                    len(oligo) - (discovery.seed_end - discovery.seed_start) if discovery.route == '3prime' else 0
                )
                seed_coordinates = {
                    (seed_primer_start + index, forward_base(position, size, strand))
                    for index, position in enumerate(range(discovery.seed_start, discovery.seed_end))
                }
                structure_coordinates = {(column['primer_index'], column['template_position']) for column in core}
                if not structure_coordinates.intersection(seed_coordinates):
                    limitation = 'The optimized duplex moved away from the discovery anchor; this anchor has no assigned site Tm.'
                    thermo.update(
                        status='no-structure',
                        tm_c=None,
                        dg_cal_mol=None,
                        dh_cal_mol=None,
                        ds_cal_mol_k=None,
                        reason=limitation,
                    )
                    ranges = Location(operator='join', parts=[])
                    primerSpan = None
                    columns = []
                    raw = None
            renderable = bool(ranges.parts) and (limitation is None or ambiguous)
            candidate = BindingCandidate(
                strand=strand,
                templateLocation=ranges,
                primerSpan=primerSpan,
                discovery=evidence,
                duplex=Duplex(
                    columns=columns,
                    raw_structure=raw,
                    structure_source='seeded-semiglobal' if ambiguous else 'primer3-thal-any',
                ),
                thermodynamics=Thermodynamics(primer_span=None, **thermo),
                three_prime=_three_prime(columns, len(oligo)),
                renderable=renderable,
                limitation=limitation,
            )
            if tail_length:
                # Restore physical primer coordinates; the excluded tail never enters Primer3.
                for column in candidate.duplex.columns:
                    if column.primer_index is not None:
                        column.primer_index += tail_length
                candidate.duplex.columns[:0] = [
                    DuplexColumn(
                        primer_index=index,
                        template_position=None,
                        primer_base=base,
                        template_base=None,
                        paired=False,
                        state='unpaired',
                    )
                    for index, base in enumerate(primer[:tail_length].upper())
                ]
                for span in (candidate.primerSpan, candidate.discovery.primerSpan):
                    if span is not None:
                        span.start += tail_length
                        span.end += tail_length
                candidate.three_prime.unpaired_indices = [
                    index + tail_length for index in candidate.three_prime.unpaired_indices
                ]
                candidate.thermodynamics.input_scope = 'concrete-3prime-segment'
                candidate.thermodynamics.primer_span = Span(start=tail_length, end=len(primer))
            candidates.append(candidate)
    # Restore discovery order before deduplication: equal-energy anchors retain
    # the same evidence route and complete thermodynamic structure as a full scan.
    candidates.sort(
        key=lambda c: (c.strand == -1, c.discovery.route == '5prime', _candidate_anchor(c, size, minimum_3prime_match))
    )
    found = {}
    for candidate in candidates:
        columns = candidate.duplex.columns
        paired = [i for i, column in enumerate(columns) if column.paired]
        key = (
            (
                candidate.strand,
                tuple((c.primer_index, c.template_position, c.paired) for c in columns[paired[0] : paired[-1] + 1]),
            )
            if candidate.renderable
            else (
                candidate.strand,
                _oriented_discovery(candidate, size)[0],
                sum(p.span.end - p.span.start for p in candidate.discovery.templateLocation.parts),
                candidate.thermodynamics.status,
            )
        )
        existing = found.get(key)
        dg = candidate.thermodynamics.dg_cal_mol
        if existing is None or (dg is not None and dg < (existing.thermodynamics.dg_cal_mol or 0)):
            found[key] = candidate
    result.candidates = sorted(
        found.values(),
        key=lambda candidate: (
            candidate.strand == -1,
            (candidate.templateLocation.parts or candidate.discovery.templateLocation.parts)[0].span.start,
            candidate.primerSpan.start if candidate.primerSpan else 0,
        ),
    )
    if result.candidates:
        result.status = 'hits'
    return result
