"""Recognize explicit GenBank writing conventions, not file provenance."""

import re

from Bio.SeqFeature import SeqFeature
from Bio.SeqRecord import SeqRecord


_SEQUENCE_NOTE = re.compile(r"sequence:\s+([A-Za-z\s]+)")
_DNA = re.compile(r"[ACGTRYSWKMBDHVN]+", re.IGNORECASE)
_COLOR = re.compile(r"#[0-9a-fA-F]{6}")


def primer_note_sequence(feature: SeqFeature) -> tuple[int, str] | None:
    """Return the single unambiguous full-oligo note and its normalized DNA."""
    if feature.type != "primer":
        return None
    notes = feature.qualifiers.get("note", [])
    candidates = []
    for index, note in enumerate(notes):
        match = _SEQUENCE_NOTE.fullmatch(note)
        if match is not None:
            sequence = "".join(match[1].split())
            if _DNA.fullmatch(sequence):
                candidates.append((index, sequence))
    return candidates[0] if len(candidates) == 1 else None


def genbank_dialect(record: SeqRecord) -> str:
    """Classify conventions before normalization consumes their qualifiers."""
    if any(primer_note_sequence(feature) is not None for feature in record.features):
        return "benchling"
    if any(key.startswith("ApEinfo_") for feature in record.features for key in feature.qualifiers):
        return "ape"
    return "standard"


def normalize_genbank_dialect(record: SeqRecord) -> None:
    """Normalize recognized conventions in the caller's copied import record."""
    for feature in record.features:
        primer = primer_note_sequence(feature)
        if primer is not None:
            index, sequence = primer
            feature.type = "primer_bind"
            feature.qualifiers.setdefault("primer_sequence", [sequence])
            notes = feature.qualifiers["note"]
            del notes[index]
            if not notes:
                del feature.qualifiers["note"]
        forward = feature.qualifiers.get("ApEinfo_fwdcolor", [])
        metadata = getattr(feature, "_molbench_annotation_metadata", {})
        if len(forward) == 1 and _COLOR.fullmatch(forward[0]) and "color" not in metadata:
            feature._molbench_annotation_metadata = {**metadata, "color": forward[0]}
            del feature.qualifiers["ApEinfo_fwdcolor"]
            if feature.qualifiers.get("ApEinfo_revcolor") == forward:
                del feature.qualifiers["ApEinfo_revcolor"]
