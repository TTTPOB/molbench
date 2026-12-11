"""Lossless canonical Molecule <-> pydna boundary; no GenBank intermediary."""

from copy import deepcopy
import io
import re
from Bio import SeqIO
from Bio.Data import CodonTable
from Bio.Seq import Seq
from datetime import date, datetime
import json
from typing import get_args

from Bio.SeqFeature import CompoundLocation, ExactPosition, Reference, SeqFeature, SimpleLocation
from Bio.SeqRecord import SeqRecord
from pydna.dseq import Dseq
from pydna.dseqrecord import Dseqrecord
from pydna.utils import LocationWithMetadata
from pydna.primer import Primer as NativePrimer

from .coordinates import canonical_location, native_location
from .genbank_dialects import normalize_genbank_dialect
from .schema_generated import (
    Annotation,
    Annotations,
    EndChemistry,
    MetadataLoss,
    Molecule,
    ExportOmission,
    SequenceExportResponse,
)


# This is in-memory metadata, never a qualifier written into a user file.
_CARRIER = "_molbench_adapter"
_COLLECTIONS = tuple(
    name for name, field in Molecule.model_fields.items() if Annotations in get_args(field.annotation)
)
_GEOMETRY = ("circular", "overhang_crick_3prime", "overhang_watson_3prime")


class MoleculeConversionError(ValueError):
    """An input cannot cross the algorithm boundary without changing its meaning."""

    def __init__(self, code: str, message: str, *, params=None):
        self.code = code
        self.params = params
        super().__init__(f"{code}: {message}")


def _dump(model):
    return model.model_dump(exclude_unset=True, by_alias=True)


def _presence(value: dict, key: str) -> str:
    return "absent" if key not in value else "null" if value[key] is None else "value"


def _circular(value: dict) -> bool:
    return value.get("circular") is True


def _geometry(record: Dseqrecord) -> dict:
    return {
        "circular": record.circular,
        "overhang_crick_3prime": record.seq.ovhg,
        "overhang_watson_3prime": record.seq.watson_ovhg,
    }


def _identity(value: dict, current: dict, defaults: dict):
    # Preserve integer identifiers and absent/null identity fields on an unchanged projection.
    for key, item in current.items():
        original = value.get(key)
        projected = str(original) if key == "id" and original is not None else original
        if projected is None:
            projected = defaults[key]
        if item != projected:
            value[key] = item


def _canonical_location(location, length: int, circular: bool, *, part_metadata=None, operator=None):
    if location is not None:
        for part in location.parts:
            if (
                part.ref is not None
                or part.ref_db is not None
                or any(type(position) is not ExactPosition for position in (part.start, part.end))
            ):
                raise MoleculeConversionError(
                    "MOLECULE_UNREPRESENTABLE_LOCATION",
                    "Fuzzy or remote locations have no exact canonical coordinates",
                )
    value = canonical_location(location, length, circular, part_metadata=deepcopy(part_metadata))
    if operator is not None and not hasattr(location, "operator"):
        value["operator"] = operator
    return value


def _file_metadata(record: SeqRecord, circular: bool) -> dict:
    annotations = deepcopy(record.annotations)
    annotations.pop(_CARRIER, None)
    value = {
        "annotations": annotations,
        "dbxrefs": deepcopy(record.dbxrefs),
        "letterAnnotations": deepcopy(dict(record.letter_annotations)),
    }
    if isinstance(annotations.get("date"), (date, datetime)):
        value["dateType"] = "datetime" if isinstance(annotations["date"], datetime) else "date"
        annotations["date"] = annotations["date"].isoformat()
    if "references" in annotations:
        annotations["references"] = [
            {
                **vars(reference),
                "location": [_canonical_location(location, len(record), circular) for location in reference.location],
            }
            for reference in annotations["references"]
        ]
    try:
        json.dumps(value, allow_nan=False)
    except (TypeError, ValueError) as cause:
        raise MoleculeConversionError("MOLECULE_UNREPRESENTABLE_METADATA", str(cause)) from cause
    return value


def _restore_file_metadata(record: Dseqrecord, value: dict):
    annotations = deepcopy(value.get("annotations", {}))
    if value.get("dateType") in ("date", "datetime"):
        kind = datetime if value["dateType"] == "datetime" else date
        annotations["date"] = kind.fromisoformat(annotations["date"])
    if "references" in annotations:
        references = []
        for item in annotations["references"]:
            reference = Reference()
            reference.__dict__.update(item)
            reference.location = [
                native_location(
                    location,
                    len(record),
                    getattr(record, "circular", record.annotations.get("topology") == "circular"),
                )
                for location in item["location"]
            ]
            references.append(reference)
        annotations["references"] = references
    record.annotations.update(annotations)
    record.dbxrefs = deepcopy(value.get("dbxrefs", []))
    record.letter_annotations = deepcopy(value.get("letterAnnotations", {}))


def _feature_name(feature: SeqFeature) -> str:
    # Preserve the established GenBank reader's qualifier priority and display-name limit.
    for key in ("label", "gene", "ApEinfo_label", "name", "product", "region_name", "organism", "locus_tag", "note"):
        values = feature.qualifiers.get(key)
        if values:
            value = values if isinstance(values, str) else values[0]
            return str(value)[:100] or "Untitled Feature"
    return "Untitled Feature"


def _notes(feature: SeqFeature) -> dict:
    return {key: deepcopy(value) for key, value in feature.qualifiers.items() if key != _CARRIER}


def _to_feature(
    annotation: Annotation, collection: str, key, length: int, circular: bool, *, sequence_id=None, sequence=None
) -> SeqFeature:
    value = _dump(annotation)
    location = value.get("location")
    try:
        native = native_location(location, length, circular) if location is not None else None
    except ValueError as cause:
        raise MoleculeConversionError("MOLECULE_INVALID_LOCATION", str(cause)) from cause
    feature = SeqFeature(
        location=native,
        type=value.get("type") or "",
        id=str(value["id"]) if value.get("id") is not None else "<unknown id>",
        qualifiers=deepcopy(value.get("notes") or {}),
    )
    metadata = {key: deepcopy(item) for key, item in value.items() if key != "location"}
    # Part decorations are not geometry. Coordinates always come from the native location.
    location_metadata = {
        key: deepcopy(item) for key, item in (location or {}).items() if key not in ("parts", "operator")
    }
    part_metadata = [
        {key: deepcopy(item) for key, item in part.items() if key not in ("span", "boundary", "strand")}
        for part in (location or {}).get("parts", [])
        for _ in native_location({"operator": "join", "parts": [part]}, length, circular).parts
    ]
    if native is not None:
        parts = [
            LocationWithMetadata(part.start, part.end, part.strand, metadata=metadata)
            for part, metadata in zip(native.parts, part_metadata)
        ]
        native = parts[0] if len(parts) == 1 else CompoundLocation(parts, operator=location["operator"])
        feature.location = native
    if location is not None:
        projected = _canonical_location(
            native, length, circular, part_metadata=part_metadata, operator=location["operator"]
        )
        projected.update(location_metadata)
        if projected != location:
            raise MoleculeConversionError(
                "MOLECULE_UNREPRESENTABLE_LOCATION", "The native read path cannot retain this Location"
            )
    feature.qualifiers[_CARRIER] = {
        "annotation": metadata,
        "collection": collection,
        "sequenceId": sequence_id,
        "key": key,
        "locationPresence": _presence(value, "location"),
        "locationMetadata": location_metadata,
        "operator": location["operator"] if location is not None else None,
        "partMetadata": part_metadata,
    }
    if (
        feature.type == "CDS"
        and native is not None
        and sequence is not None
        and ("translation" in feature.qualifiers or "transl_except" in feature.qualifiers)
    ):
        # This baseline detects semantic changes; product geometry still comes only from native parts.
        feature.qualifiers[_CARRIER]["cdsSource"] = {
            "sequence": str(feature.extract(Seq(sequence))).upper(),
            "location": deepcopy(native),
        }
    return feature


def _import_features(record: SeqRecord, losses: list[MetadataLoss] | None, sequence_id):
    """Project only external locations; algorithm inputs and lossless roundtrips stay exact."""
    length = len(record)
    circular = getattr(record, "circular", record.annotations.get("topology") == "circular")
    features = []
    for index, feature in enumerate(record.features):
        location = feature.location
        kept, kept_indices, fuzzy, omitted = [], [], [], []
        for part_index, part in enumerate(location.parts if location is not None else []):
            if (
                part.ref is not None
                or part.ref_db is not None
                or not all(isinstance(position, int) for position in (part.start, part.end))
            ):
                omitted.append(part_index)
                continue
            start, end = int(part.start), int(part.end)
            if (
                start < 0
                or end < start
                or start > length
                or (start == length and end > start)
                or (end > length if not circular else end - start > length)
            ):
                omitted.append(part_index)
                continue
            if any(type(position) is not ExactPosition for position in (part.start, part.end)):
                fuzzy.append(part_index)
            kept.append(SimpleLocation(start, end, strand=part.strand))
            kept_indices.append(part_index)
        physical = hasattr(feature, "_molbench_primer_id") or bool(
            getattr(feature, "_molbench_annotation_metadata", {}).get("bases")
        )
        identity = dict(
            sequenceId=sequence_id,
            collection="primers" if physical else "features",
            annotationId=feature.id if feature.id != "<unknown id>" else f"feature-{index + 1}",
            annotationName=_feature_name(feature),
            fields=["location"],
        )
        for code, indices, omitted_feature in (
            ("IMPORT_LOCATION_FUZZINESS_DROPPED", fuzzy, False),
            ("IMPORT_LOCATION_OMITTED", omitted, not kept),
        ):
            if indices or (code == "IMPORT_LOCATION_OMITTED" and not kept):
                if losses is None:
                    raise MoleculeConversionError(
                        "MOLECULE_IMPORT_LOSS_REPORT_REQUIRED", "An import loss collector is required"
                    )
                losses.append(
                    MetadataLoss(
                        **{key: value for key, value in identity.items() if value is not None},
                        code=code,
                        partIndices=indices,
                        omittedFeature=omitted_feature,
                    )
                )
        if not kept:
            continue
        # Reports and retained features share source identity even when earlier features were omitted.
        if feature.id == "<unknown id>":
            feature.id = f"feature-{index + 1}"
        feature.location = kept[0] if len(kept) == 1 else CompoundLocation(kept, operator=location.operator)
        # SimpleLocation cannot carry an order operator after unsupported siblings are removed.
        feature._molbench_location_operator = getattr(location, "operator", "join")
        if hasattr(feature, "_molbench_part_metadata"):
            feature._molbench_part_metadata = [feature._molbench_part_metadata[i] for i in kept_indices]
        features.append(feature)
    record.features = features


def _from_feature(
    feature: SeqFeature, index: int, length: int, circular: bool, *, algorithm_product=False
) -> tuple[str, str | None, dict]:
    carrier = feature.qualifiers.get(_CARRIER)
    if not isinstance(carrier, dict):
        physical_primer = hasattr(feature, "_molbench_primer_id") or bool(
            getattr(feature, "_molbench_annotation_metadata", {}).get("bases")
        )
        return (
            "primers" if physical_primer else "features",
            None,
            {
                **getattr(feature, "_molbench_annotation_metadata", {}),
                "id": feature.id if feature.id != "<unknown id>" else f"feature-{index + 1}",
                "type": feature.type,
                **({"primerId": feature._molbench_primer_id} if hasattr(feature, "_molbench_primer_id") else {}),
                "notes": _notes(feature),
                "location": _canonical_location(
                    feature.location,
                    length,
                    circular,
                    part_metadata=None if algorithm_product else getattr(feature, "_molbench_part_metadata", None),
                    operator=getattr(feature, "_molbench_location_operator", None),
                ),
                "name": _feature_name(feature),
            },
        )
    value = deepcopy(carrier["annotation"])
    if algorithm_product and isinstance(value.get("bindingSearch"), dict):
        # Inherited search evidence belongs to the input template, not this product's axis.
        value["bindingSearch"]["stale"] = True
    if hasattr(feature, "_molbench_primer_id"):
        value["primerId"] = feature._molbench_primer_id
    _identity(value, {"id": feature.id, "type": feature.type}, {"id": "<unknown id>", "type": ""})
    original_notes = {key: item for key, item in (value.get("notes") or {}).items() if key != _CARRIER}
    if _notes(feature) != original_notes:
        value["notes"] = _notes(feature)
    presence = carrier["locationPresence"]
    if feature.location is not None or presence == "value":
        location = _canonical_location(
            feature.location,
            length,
            circular,
            part_metadata=[getattr(part, "metadata", {}) for part in feature.location.parts]
            if feature.location is not None
            else [],
            operator=carrier["operator"],
        )
        location.update(deepcopy(carrier["locationMetadata"]))
        value["location"] = location
    elif presence == "null":
        value["location"] = None
    return carrier["collection"], carrier["key"], value


def primer_to_record(primer) -> NativePrimer:
    """Carry authored oligo annotations through the same native feature boundary as DNA."""
    annotations = primer.oligoFeatures
    features = [
        _to_feature(
            annotation, "features", None, len(primer.sequence), False, sequence_id=primer.id, sequence=primer.sequence
        )
        for annotation in (annotations.values() if isinstance(annotations, dict) else annotations or [])
        if annotation.location is not None and annotation.location.parts
    ]
    return NativePrimer(SeqRecord(Seq(primer.sequence), id=str(primer.id), name=primer.name, features=features))


def molecule_to_dseqrecord(molecule: Molecule, *, for_algorithm: bool = False) -> Dseqrecord:
    """Project a generated DTO into native sequence/features, retaining only non-native metadata.

    P/OH chemistry and display/open metadata have no pydna equivalent. They travel
    in record.annotations and per-feature qualifiers. Geometry is never cached.
    """
    value = _dump(molecule)
    if (
        not isinstance(molecule.sequence, str)
        or molecule.isProtein
        or molecule.isRna
        or molecule.noSequence
        or molecule.strandedness not in (None, "double")
    ):
        raise MoleculeConversionError("MOLECULE_UNSUPPORTED_CONTENT", "The algorithm boundary requires complete DNA")
    circular = _circular(value)
    left, right = molecule.overhang_crick_3prime or 0, molecule.overhang_watson_3prime or 0
    if circular and (left or right):
        raise MoleculeConversionError("MOLECULE_INVALID_END_GEOMETRY", "A circle cannot have terminal overhangs")
    try:
        sequence = Dseq.from_full_sequence_and_overhangs(molecule.sequence, left, right)
        if str(sequence) != molecule.sequence or sequence.ovhg != left or sequence.watson_ovhg != right:
            raise ValueError("The overhangs do not define the supplied complete sequence")
        record = Dseqrecord(
            sequence,
            circular=circular,
            id=str(molecule.id) if molecule.id is not None else "<unknown id>",
            name=molecule.name if molecule.name is not None else "<unknown name>",
            description=molecule.description if molecule.description is not None else "<unknown description>",
        )
    except ValueError as cause:
        raise MoleculeConversionError("MOLECULE_INVALID_END_GEOMETRY", str(cause)) from cause
    if "biopython" in value:
        _restore_file_metadata(record, value["biopython"])
    collections = {}
    for collection in _COLLECTIONS:
        if collection not in value:
            continue
        items = getattr(molecule, collection)
        collections[collection] = None if items is None else {} if isinstance(items, dict) else []
        for key, annotation in items.items() if isinstance(items, dict) else enumerate(items or []):
            # Native slicing cannot carry features without a location. The result helper reports them.
            if for_algorithm and (annotation.location is None or not annotation.location.parts):
                continue
            record.features.append(
                _to_feature(
                    annotation,
                    collection,
                    key if isinstance(items, dict) else None,
                    len(record),
                    circular,
                    sequence_id=molecule.id,
                    sequence=molecule.sequence,
                )
            )
    record.annotations[_CARRIER] = {
        "metadata": {
            key: deepcopy(item) for key, item in value.items() if key not in (*_COLLECTIONS, *_GEOMETRY, "sequence")
        },
        "collections": collections,
        "presence": {key: _presence(value, key) for key in _GEOMETRY},
    }
    return record


def _refresh_product_translation(feature, sequence, losses):
    qualifiers = feature.qualifiers
    carrier = qualifiers.get(_CARRIER, {})
    original = carrier.get("cdsSource")
    if original is None:
        return

    def first(notes, key):
        value = notes.get(key, ["1"])
        return value[0] if isinstance(value, list) and value else value

    original_notes = carrier["annotation"].get("notes") or {}
    coding = feature.extract(sequence)
    changed = str(coding).upper() != original["sequence"] or str(first(qualifiers, "codon_start")) != str(
        first(original_notes, "codon_start")
    )
    omitted = []
    if feature.location != original["location"] and "transl_except" in qualifiers:
        qualifiers.pop("transl_except")
        omitted.append("notes.transl_except")
    if changed and "translation" in qualifiers:
        try:
            if any(original_notes.get(key) for key in ("transl_except", "exception", "ribosomal_slippage")):
                raise ValueError("Changed CDS has translation exceptions that cannot be projected")
            codon_start, table = int(first(qualifiers, "codon_start")), int(first(qualifiers, "transl_table"))
            if codon_start not in (1, 2, 3) or table not in CodonTable.ambiguous_dna_by_id:
                raise ValueError("Unsupported CDS translation qualifiers")
            coding = coding[codon_start - 1 :]
            protein = str(coding[: len(coding) // 3 * 3].translate(table=table)).removesuffix("*")
            old_translation = first(original_notes, "translation")
            if (
                not carrier.get("fivePrimeRemoved")
                and codon_start == 1
                and (
                    str(old_translation).startswith("M")
                    and str(coding[:3]).upper() in CodonTable.ambiguous_dna_by_id[table].start_codons
                )
            ):
                protein = "M" + protein[1:]
            qualifiers["translation"] = [protein]
        except (ValueError, TypeError, CodonTable.TranslationError):
            # A stale full-template protein is not evidence about this product.
            qualifiers.pop("translation")
            omitted.append("notes.translation")
    if omitted and losses is not None:
        identity = {
            "sequenceId": carrier.get("sequenceId"),
            "annotationId": carrier["annotation"].get("id"),
            "annotationName": carrier["annotation"].get("name"),
        }
        losses.append(
            MetadataLoss(
                code="ALGORITHM_TRANSLATION_QUALIFIER_OMITTED",
                **{key: value for key, value in identity.items() if value is not None},
                collection=carrier.get("collection", "features"),
                fields=omitted,
                partIndices=[],
                omittedFeature=False,
            )
        )


def molecule_from_record(
    record: SeqRecord,
    *,
    end_chemistry: EndChemistry | None = None,
    output_name: str | None = None,
    algorithm_product: bool = False,
    file_import: bool = False,
    import_losses: list[MetadataLoss] | None = None,
    product_losses: list[MetadataLoss] | None = None,
    report_sequence_id=None,
    omit_reference_locations: bool = False,
) -> Molecule:
    """Read a Bio/pydna record into the generated canonical DTO.

    Native pydna has no P/OH state. Imported files start at unknown; callers creating
    algorithm products pass their computed chemistry explicitly. No chemistry is
    inferred from overhang geometry or enzyme-looking bases.
    """
    if output_name is not None or file_import or algorithm_product or omit_reference_locations:
        record = deepcopy(record)
    if output_name is not None:
        record.name = output_name
    if file_import:
        normalize_genbank_dialect(record)
        for feature in record.features:
            if feature.type == "primer_bind":
                # GenBank continuation whitespace is not part of an oligo, including its source qualifier.
                for key in ("primer_sequence", "sg_primer_sequence"):
                    if key in feature.qualifiers:
                        feature.qualifiers[key] = ["".join(value.split()) for value in feature.qualifiers[key]]
                sequence = feature.qualifiers.get("primer_sequence") or feature.qualifiers.get("sg_primer_sequence")
                if sequence:
                    feature._molbench_annotation_metadata = {
                        **getattr(feature, "_molbench_annotation_metadata", {}),
                        "bases": sequence[0],
                    }
        _import_features(record, import_losses, record.id if report_sequence_id is None else report_sequence_id)
    if algorithm_product or omit_reference_locations:
        # Citations survive, but parent-axis REFERENCE coverage is not product feature geometry.
        for reference in record.annotations.get("references", []):
            reference.location = []
    file_metadata = None
    if not isinstance(record, Dseqrecord):
        molecule_type = record.annotations.get("molecule_type", "DNA").lower()
        if "rna" in molecule_type or "protein" in molecule_type:
            if not file_import:
                raise MoleculeConversionError("MOLECULE_UNSUPPORTED_CONTENT", "The algorithm boundary requires DNA")
            circular = record.annotations.get("topology") == "circular"
            value = dict(
                id=record.id,
                name=record.name,
                description=record.description,
                sequence=str(record.seq),
                circular=circular,
                isProtein="protein" in molecule_type,
                isRna="rna" in molecule_type,
                biopython=_file_metadata(record, circular),
                features=[
                    _from_feature(feature, index, len(record), circular)[2]
                    for index, feature in enumerate(record.features)
                ],
            )
            if value["isProtein"]:
                value["proteinSequence"] = str(record.seq)
            return Molecule.model_validate(value)
        circular = record.annotations.get("topology") == "circular"
        file_metadata = _file_metadata(record, circular)
        record = Dseqrecord(deepcopy(record), circular=circular)
    if record.seq.ovhg is None or record.seq.watson_ovhg is None:
        raise MoleculeConversionError(
            "MOLECULE_UNSUPPORTED_CONTENT", "The algorithm boundary requires duplex geometry"
        )
    rebuilt = Dseq.from_full_sequence_and_overhangs(str(record.seq), record.seq.ovhg, record.seq.watson_ovhg)
    if (rebuilt.watson, rebuilt.crick) != (record.seq.watson, record.seq.crick):
        raise MoleculeConversionError(
            "MOLECULE_UNSUPPORTED_CONTENT", "Complete sequence and overhangs cannot represent these physical strands"
        )
    # Algorithm products read root metadata only from native records, never from an input DTO carrier.
    carrier = None if algorithm_product else record.annotations.get(_CARRIER)
    value = deepcopy(carrier["metadata"]) if carrier else {}
    if carrier:
        _identity(
            value,
            {"id": record.id, "name": record.name, "description": record.description},
            {"id": "<unknown id>", "name": "<unknown name>", "description": "<unknown description>"},
        )
        for key, item in _geometry(record).items():
            state = carrier["presence"][key]
            if state != "absent":
                value[key] = None if state == "null" else item
        if record.circular and value.get("circular") is None:
            value["circular"] = True
        for key, item in (
            ("overhang_crick_3prime", record.seq.ovhg),
            ("overhang_watson_3prime", record.seq.watson_ovhg),
        ):
            if item:
                value[key] = item
    else:
        value.update(_geometry(record), id=record.id, name=record.name, description=record.description)
        value["biopython"] = file_metadata if file_metadata is not None else _file_metadata(record, record.circular)
        value["endChemistry"] = {"watson5Prime": "unknown", "crick5Prime": "unknown"}
    value["sequence"] = str(record.seq)
    if not algorithm_product and getattr(record, "_molbench_chromatogram", None) is not None:
        value["chromatogramData"] = _dump(record._molbench_chromatogram)
    if algorithm_product:
        for key in ("methylation", "chromatogramData", "duplex"):
            value.pop(key, None)
    if end_chemistry is not None:
        value["endChemistry"] = _dump(end_chemistry)
    collections = deepcopy(carrier["collections"]) if carrier else {collection: [] for collection in _COLLECTIONS}
    for index, feature in enumerate(record.features):
        if algorithm_product:
            _refresh_product_translation(feature, Seq(str(record.seq)), product_losses)
        collection, key, annotation = _from_feature(
            feature, index, len(record), record.circular, algorithm_product=algorithm_product
        )
        if collection not in collections or collections[collection] is None:
            collections[collection] = {} if key is not None else []
        if isinstance(collections[collection], dict):
            if key in collections[collection]:
                raise MoleculeConversionError("MOLECULE_DUPLICATE_ANNOTATION_KEY", f"{collection}.{key}")
            collections[collection][key] = annotation
        else:
            collections[collection].append(annotation)
    value.update(collections)
    return Molecule.model_validate(value)


def metadata_losses(inputs, products=()) -> list[MetadataLoss]:
    """One explicit loss policy for every algorithm product; no coordinate inverse mapping."""
    reports = []
    output_keys = set.intersection(*(set(_dump(product)) for product in products)) if products else set()
    for molecule in inputs:
        root_fields = (set(molecule.model_extra or {}) - {"biopython"}) | {
            key
            for key in ("methylation", "chromatogramData", "duplex", "extraLines")
            if getattr(molecule, key, None) is not None
        }
        missing = root_fields - output_keys
        if missing:
            reports.append(
                MetadataLoss(
                    code="ALGORITHM_MOLECULE_METADATA_OMITTED",
                    **({"sequenceId": molecule.id} if molecule.id is not None else {}),
                    partIndices=[],
                    fields=sorted(missing),
                    omittedFeature=False,
                )
            )
        for collection in (*_COLLECTIONS, "oligoFeatures"):
            annotations = getattr(molecule, collection, None)
            for annotation in annotations.values() if isinstance(annotations, dict) else annotations or []:
                location = annotation.location
                base = {
                    key: value
                    for key, value in dict(
                        sequenceId=molecule.id,
                        collection=collection,
                        annotationId=annotation.id,
                        annotationName=annotation.name,
                    ).items()
                    if value is not None
                }
                if location is None or not location.parts:
                    reports.append(
                        MetadataLoss(
                            **base,
                            code="ALGORITHM_EMPTY_LOCATION_OMITTED",
                            partIndices=[],
                            fields=["location"],
                            omittedFeature=True,
                        )
                    )
                    continue
    return reports


# These user-visible annotation collections are file features; computed analysis tracks are not exports.
_EXPORT_COLLECTIONS = {"features", "primers", "parts", "warnings", "assemblyPieces", "lineageAnnotations"}


def export_molecule(molecule: Molecule, format: str) -> SequenceExportResponse:
    """Write the standard user-file boundary and report every unprintable annotation."""
    if format not in ("genbank", "fasta"):
        raise MoleculeConversionError("SEQUENCE_EXPORT_FORMAT_UNSUPPORTED", str(format))
    # Dumping the whole molecule per feature makes annotation export quadratic.
    circular = molecule.circular is True
    if molecule.isProtein or molecule.isRna:
        sequence = (
            molecule.proteinSequence
            if molecule.isProtein and molecule.proteinSequence is not None
            else molecule.sequence
        )
        record = SeqRecord(
            Seq(sequence or ""),
            id=str(molecule.id or "sequence"),
            name=molecule.name or "sequence",
            description=molecule.description or "",
        )
        record.annotations["molecule_type"] = "protein" if molecule.isProtein else "RNA"
        record.annotations["topology"] = "circular" if circular else "linear"
        if getattr(molecule, "biopython", None):
            _restore_file_metadata(record, molecule.biopython)
    else:
        record = molecule_to_dseqrecord(molecule)
    omissions = []
    features = []
    for collection in _COLLECTIONS if format == "genbank" else ():
        if collection not in _EXPORT_COLLECTIONS:
            continue
        annotations = getattr(molecule, collection)
        for key, annotation in annotations.items() if isinstance(annotations, dict) else enumerate(annotations or []):
            identity = {
                key: value
                for key, value in {"collection": collection, "id": annotation.id, "name": annotation.name}.items()
                if value is not None
            }
            location = annotation.location
            if location is None or not location.parts:
                omissions.append(
                    ExportOmission(
                        **identity,
                        omittedParts=0,
                        omittedFeature=True,
                    )
                )
                continue
            feature = _to_feature(annotation, collection, None, len(record), circular)
            feature.qualifiers = {key: deepcopy(item) for key, item in feature.qualifiers.items() if key != _CARRIER}
            omitted = []
            if collection == "primers" and annotation.bases:
                feature.qualifiers["primer_sequence"] = [annotation.bases]
            for key, item in list(feature.qualifiers.items()):
                values = item if isinstance(item, list) else [item]
                if any(not isinstance(value, (str, int, float)) or isinstance(value, bool) for value in values):
                    omitted.append(key)
                    del feature.qualifiers[key]
                else:
                    # GenBank continuation whitespace is a file boundary normalization, never a DTO edit.
                    feature.qualifiers[key] = [
                        " ".join(value.splitlines()) if isinstance(value, str) else value for value in values
                    ]
            strand_unrepresented = any(part.strand == 0 for part in location.parts)
            if omitted or strand_unrepresented:
                omissions.append(
                    ExportOmission(
                        **identity,
                        omittedParts=0,
                        omittedFeature=False,
                        omittedQualifiers=omitted,
                        strandUnrepresented=strand_unrepresented,
                    )
                )
            if annotation.name and "label" not in feature.qualifiers:
                feature.qualifiers["label"] = [annotation.name]
            features.append(feature)
    record.features = features
    record.annotations.pop(_CARRIER, None)
    if record.annotations.get("date") is None:
        record.annotations.pop("date", None)
    record.annotations["topology"] = "circular" if circular else "linear"
    if format == "fasta":
        record.id = molecule.name or "Untitled Sequence"
        record.description = molecule.description or ""
    record.name = re.sub(r"\s", "_", record.name)
    stream = io.StringIO()
    try:
        SeqIO.write(record, stream, format)
    except (ValueError, TypeError) as cause:
        raise MoleculeConversionError("SEQUENCE_EXPORT_FAILED", str(cause)) from cause
    return SequenceExportResponse(text=stream.getvalue(), omissions=omissions if format == "genbank" else [])
