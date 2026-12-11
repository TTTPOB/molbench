"""Physical terminal-strand geometry, using pydna's explicit duplex alignment."""

from pydna.dseq import Dseq
from pydna.dseqrecord import Dseqrecord
from Bio.SeqFeature import Location
from pydna.utils import location_boundaries

from .schema_generated import (
    EndChemistry,
    LigationAssessment,
    LigationJunction,
    LigationStrands,
    TerminalSide,
    TerminalStrand,
)
from .molecule_adapter import MoleculeConversionError
from .coordinates import parse_insdc
from .coordinate_dto import cut_to_http
from .strand_coordinates import forward_base, forward_boundary
from .runtime_locks import restriction_lock


def chemistry_for(sequence_id, inputs) -> dict:
    item = next((item for item in inputs or [] if str(item.id) == str(sequence_id)), None)
    state = item.endChemistry if item is not None else None
    value = state.model_dump(exclude_unset=True) if state is not None else {}
    value = {key: value.get(key) or "unknown" for key in ("watson5Prime", "crick5Prime")}
    if any(item not in ("P", "OH", "unknown") for item in value.values()):
        raise MoleculeConversionError("MOLECULE_INVALID_END_CHEMISTRY", "Expected P, OH or unknown")
    return value


def reverse_chemistry(state: dict) -> dict:
    return {'watson5Prime': state['crick5Prime'], 'crick5Prime': state['watson5Prime']}


def sealing_status(seals: list[str]) -> str:
    if not seals or 'unknown' in seals:
        return 'unknown'
    if all(seal == 'sealed' for seal in seals):
        return 'sealed'
    return 'nicked' if 'sealed' in seals else 'unsealed'


def _cut_region_positions(cut_watson: int, overhang: int, length: int, circular: bool) -> list[int]:
    """Base indices of the overhang region a cut leaves, in the cut's own frame.

    pydna's sign convention applies: a negative overhang is a 5' overhang whose
    region starts at cut_watson and runs to its right, a positive overhang is a
    3' overhang whose region ends at cut_watson, and a blunt cut has no region
    (its recorded location is a zero-length between position instead).
    """
    if overhang < 0:
        positions = range(cut_watson, cut_watson - overhang)
    elif overhang > 0:
        positions = range(cut_watson - overhang, cut_watson)
    else:
        return []
    return [position % length if circular else position for position in positions]


def _location_positions(location: Location) -> list[int]:
    return [int(position) for part in location.parts for position in range(int(part.start), int(part.end))]


def _cut_candidates(template: Dseqrecord, restriction_enzymes) -> list[tuple[int, int, str | None]]:
    """Every cut that can bound a piece of this input.

    Enzyme cuts come with their name; a linear material's own sticky termini are
    also candidates (with no enzyme), because a pre-digested fragment can be
    ligated without this reaction cutting it.
    """
    with restriction_lock:
        candidates = [
            (cut_watson, overhang, str(enzyme))
            for (cut_watson, overhang), enzyme in template.seq.get_cutsites(restriction_enzymes)
        ]
    if not template.circular:
        for overhang, cutsite in (
            (template.seq.left_ovhg, template.seq.get_left_end_as_cutsite),
            (template.seq.right_ovhg, template.seq.get_right_end_as_cutsite),
        ):
            if overhang:
                (cut_watson, cut_overhang), _ = cutsite()
                candidates.append((cut_watson, cut_overhang, None))
    return candidates


def _recorded_end_cut(
    value: str | None, template: Dseqrecord, candidates: list, reverse_complemented: bool
) -> dict | None:
    """Resolve one recorded end location to the input's own forward-strand cut.

    left_location/right_location describe the end in the fragment's assembly
    orientation, so a reverse-complemented fragment mirrors them
    (length - 1 - index) before matching the stored forward-strand candidates.
    """
    if value is None:
        return None
    length = len(template)
    circular = template.circular
    location = parse_insdc(value, length, circular)
    positions = _location_positions(location)
    if positions:
        target = sorted(
            forward_base(position, length, -1) if reverse_complemented else position for position in positions
        )
        matches = [
            candidate
            for candidate in candidates
            if sorted(_cut_region_positions(candidate[0], candidate[1], length, circular)) == target
        ]
    else:
        boundary = int(location.parts[0].start)
        target = forward_boundary(boundary, length, reverse_complemented, circular)
        matches = [candidate for candidate in candidates if candidate[1] == 0 and candidate[0] == target]
    enzyme_matches = [candidate for candidate in matches if candidate[2] is not None]
    if len({(candidate[0], candidate[1]) for candidate in enzyme_matches}) > 1:
        found = ', '.join(sorted(candidate[2] for candidate in enzyme_matches))
        raise ValueError(
            f'End location {value!r} matches several restriction cuts ({found}); '
            'the recorded assembly and the computed restriction sites disagree.'
        )
    if enzyme_matches:
        # Isoschizomers cut identically, so either name describes the same cut;
        # the alphabetical first one keeps the response deterministic.
        cut_watson, overhang, enzyme = min(enzyme_matches, key=lambda candidate: candidate[2])
        return cut_to_http({'enzyme': enzyme, 'cut_watson': int(cut_watson), 'overhang': int(overhang)})
    if len(matches) == 1:
        # The material's own pre-cut sticky terminus: this reaction did not cut it.
        return None
    raise ValueError(
        f'End location {value!r} matches {len(matches)} ends of the input; '
        'the recorded assembly and the computed restriction sites disagree.'
    )


def restriction_input_cuts(source: dict, templates: dict, cut_candidates: dict) -> list[dict]:
    """The actual cut behind every recorded end, in each input's stored forward coordinates.

    Aligned one to one with source['input']. An end that is an original terminus
    of the input material (including a pre-digested sticky end) was not cut by
    this reaction and is reported as None.
    """
    entries = []
    for index, ref in enumerate(source['input']):
        sequence_id = ref['sequence']
        template = templates.get(sequence_id)
        if template is None:
            raise ValueError(f'Input {sequence_id} is missing from the submitted sequences.')
        reverse_complemented = bool(ref.get('reverse_complemented'))
        entries.append(
            {
                'inputIndex': index,
                'sequenceId': sequence_id,
                'left': _recorded_end_cut(
                    ref.get('left_location'), template, cut_candidates[sequence_id], reverse_complemented
                ),
                'right': _recorded_end_cut(
                    ref.get('right_location'), template, cut_candidates[sequence_id], reverse_complemented
                ),
            }
        )
    return entries


def assess_ligation(
    source: dict,
    inputs: list | None,
    templates: dict | None = None,
    restriction: bool = False,
    cut_candidates: dict | None = None,
) -> LigationAssessment:
    """Assess only the new junctions in the mature algorithm's actual order."""
    refs = source['input']
    states = [chemistry_for(ref['sequence'], inputs) for ref in refs]
    states = [
        reverse_chemistry(state) if ref.get('reverse_complemented') else state for ref, state in zip(refs, states)
    ]
    oriented = []
    for ref in refs:
        template = (templates or {}).get(ref['sequence'])
        oriented.append(
            template.reverse_complement() if template is not None and ref.get('reverse_complemented') else template
        )
    if restriction:
        for ref, state, template in zip(refs, states, oriented):
            if template is None:
                continue
            for side, key, natural in [
                ('left', 'watson5Prime', (0, abs(template.seq.ovhg))),
                ('right', 'crick5Prime', (len(template) - abs(template.seq.watson_ovhg), len(template))),
            ]:
                value = ref.get(side + '_location')
                if value is not None and (
                    template.circular
                    or location_boundaries(parse_insdc(value, len(template), template.circular)) != natural
                ):
                    state[key] = 'P'
    pairs = list(zip(range(len(refs) - 1), range(1, len(refs))))
    if source.get('circular'):
        pairs.append((len(refs) - 1, 0))
    junctions = []
    all_seals = []
    for left, right in pairs:
        watson_p = states[right]['watson5Prime']
        crick_p = states[left]['crick5Prime']
        seals = {
            'watson': {'P': 'sealed', 'OH': 'unsealed', 'unknown': 'unknown'}[watson_p],
            'crick': {'P': 'sealed', 'OH': 'unsealed', 'unknown': 'unknown'}[crick_p],
        }
        geometry_reason = None
        if not restriction and oriented[left] is not None and oriented[right] is not None:
            expected = [abs(oriented[left].seq.watson_ovhg), abs(oriented[right].seq.ovhg)]
            actual = [
                len(parse_insdc(refs[left]['right_location'], len(oriented[left]), oriented[left].circular)),
                len(parse_insdc(refs[right]['left_location'], len(oriented[right]), oriented[right].circular)),
            ]
            if expected != actual:
                seals = {'watson': 'unknown', 'crick': 'unknown'}
                geometry_reason = 'Partial sticky overlap; immediate 3prime-OH/5prime adjacency is not established.'
        all_seals.extend(seals.values())
        junctions.append(
            LigationJunction(
                leftInputIndex=left,
                rightInputIndex=right,
                leftSequenceId=refs[left]['sequence'],
                rightSequenceId=refs[right]['sequence'],
                fivePrime=LigationStrands(watson=watson_p, crick=crick_p),
                seals=LigationStrands(**seals),
                status=sealing_status(list(seals.values())),
                **({'reason': geometry_reason} if geometry_reason else {}),
            )
        )
    return LigationAssessment(
        status=sealing_status(all_seals),
        junctions=junctions,
        scope='new-junctions-only',
        assumption='Standard unmodified 3prime-OH; existing internal nicks and other modifications are not evaluated.',
        inputCuts=restriction_input_cuts(source, templates or {}, cut_candidates or {}) if restriction else [],
    )


def add_product_end_states(
    result: dict,
    inputs: list | None,
    method: str,
    default_sequence_id: int | None = None,
    templates: dict | None = None,
    restriction_enzymes=None,
) -> dict:
    """Write reaction chemistry and ligation assessment into each canonical product."""
    cut_candidates = {}
    if method == 'restriction_and_ligation':
        if restriction_enzymes is None:
            raise ValueError('restriction_and_ligation end states need the reaction enzymes.')
        cut_candidates = {
            sequence_id: _cut_candidates(template, restriction_enzymes)
            for sequence_id, template in (templates or {}).items()
        }
    for source, molecule in zip(result['sources'], result['sequences']):
        source = source if isinstance(source, dict) else source.model_dump(mode='json')
        refs = source['input'] or ([{'sequence': default_sequence_id}] if default_sequence_id is not None else [])
        state = chemistry_for(refs[0]['sequence'], inputs) if refs else chemistry_for(None, ())
        entry = {}
        if method == 'restriction':
            state = {
                **state,
                **({'watson5Prime': 'P'} if source.get('left_edge') is not None else {}),
                **({'crick5Prime': 'P'} if source.get('right_edge') is not None else {}),
            }
        elif method == 'oligonucleotide_hybridization':
            state = {
                'watson5Prime': chemistry_for(refs[0]['sequence'], inputs)['watson5Prime'],
                'crick5Prime': chemistry_for(refs[1]['sequence'], inputs)['watson5Prime'],
            }
        elif method in ('ligation', 'restriction_and_ligation'):
            entry['ligation'] = assess_ligation(
                source, inputs, templates, method == 'restriction_and_ligation', cut_candidates
            )
            if source.get('circular'):
                state = chemistry_for(None, ())
            else:
                first = chemistry_for(refs[0]['sequence'], inputs)
                last = chemistry_for(refs[-1]['sequence'], inputs)
                if refs[0].get('reverse_complemented'):
                    first = reverse_chemistry(first)
                if refs[-1].get('reverse_complemented'):
                    last = reverse_chemistry(last)
                state = {'watson5Prime': first['watson5Prime'], 'crick5Prime': last['crick5Prime']}
        elif method in ('pcr', 'overlap_pcr'):
            forward_id = source['forward_primer'] if method == 'overlap_pcr' else refs[0]['sequence']
            reverse_id = source['reverse_primer'] if method == 'overlap_pcr' else refs[-1]['sequence']
            state = {
                'watson5Prime': chemistry_for(forward_id, inputs)['watson5Prime'],
                'crick5Prime': chemistry_for(reverse_id, inputs)['watson5Prime'],
            }
        elif method != 'polymerase_extension':
            state = chemistry_for(None, ())
        molecule.endChemistry = EndChemistry.model_validate(state)
        if "ligation" in entry:
            molecule.ligation = LigationAssessment.model_validate(entry["ligation"])
    return result


def describe_duplex(sequence: Dseq) -> dict:
    """Return both complete physical strands, never an RC of the union string."""
    left_watson, left_crick = sequence.left_end_position()
    right_watson, right_crick = sequence.right_end_position()
    left_type, left_bases = sequence.five_prime_end()
    right_type, right_bases = sequence.three_prime_end()
    return {
        'sequence': str(sequence),
        'circular': sequence.circular,
        'watson': sequence.watson,
        'crick': sequence.crick,
        'strand_coordinate_convention': 'both strands 5prime-to-3prime; template ranges 0-based-half-open',
        'watsonSpan': {'start': left_watson, 'end': right_watson},
        'crickSpan': {'start': left_crick, 'end': right_crick},
        'overhang_crick_3prime': sequence.ovhg,
        'overhang_watson_3prime': sequence.watson_ovhg,
        'left': {'polarity': left_type, 'bases': left_bases.upper()},
        'right': {'polarity': right_type, 'bases': right_bases.upper()},
    }


def edit_terminal_strand(
    sequence: Dseq,
    *,
    side: TerminalSide,
    strand: TerminalStrand,
    remove: int,
    insert: str,
) -> Dseq:
    """Replace an explicitly selected chain terminus without moving the other chain.

    Insert is always the selected strand's own 5prime-to-3prime string. The
    retained paired core anchors alignment; no string search guesses a register.
    pydna rejects mismatched paired bases and internally disconnected strands.
    """
    if sequence.circular:
        raise ValueError('Terminal editing requires linear DNA.')
    if side not in ('left', 'right') or strand not in ('watson', 'crick'):
        raise ValueError('Choose a physical side and strand.')
    chain = sequence.watson if strand == 'watson' else sequence.crick
    if isinstance(remove, bool) or not isinstance(remove, int) or not 0 <= remove < len(chain):
        raise ValueError('Remove must retain at least one base of the selected strand.')
    if not isinstance(insert, str) or any(base not in 'ACGTRYSWKMBDHVNacgtryswkmbdhvn' for base in insert):
        raise ValueError('Insert must be an unmodified DNA IUPAC string.')
    insert = insert.upper()
    at_five_prime = (side == 'left') == (strand == 'watson')
    edited = insert + chain[remove:] if at_five_prime else chain[: len(chain) - remove] + insert
    watson = edited if strand == 'watson' else sequence.watson
    crick = edited if strand == 'crick' else sequence.crick
    ovhg = sequence.ovhg
    if side == 'left':
        # ovhg is Watson-left minus Crick-left in the same physical coordinate frame.
        delta = remove - len(insert)
        ovhg += delta if strand == 'watson' else -delta
    return Dseq(watson, crick, ovhg=ovhg)
