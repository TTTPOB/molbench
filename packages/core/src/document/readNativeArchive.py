"""Independent MolBench native reader; generate molbench_pb2.py from packages/protocol/molbench.proto first."""
import json
import sys
import zlib
from pathlib import Path

import zstandard
from molbench_pb2 import Archive, History


def unpack(segment, label):
    if segment.algorithm != "zstd":
        raise ValueError(f"{label}: unsupported compression {segment.algorithm}")
    if zlib.crc32(segment.data) != segment.storedChecksum:
        raise ValueError(f"{label}: compressed checksum mismatch")
    try:
        data = zstandard.ZstdDecompressor().decompress(segment.data, max_output_size=segment.rawSize)
    except zstandard.ZstdError as error:
        raise ValueError(f"{label}: zstd decompression failed: {error}") from error
    if len(data) != segment.rawSize or zlib.crc32(data) != segment.checksum:
        raise ValueError(f"{label}: original size/checksum mismatch")
    return data


def coordinate_records(message, path):
    """Expose numeric typed coordinates without printing biological content or opaque metadata."""
    name = message.DESCRIPTOR.name
    if name == "Location":
        parts = []
        for part in message.parts:
            geometry = part.WhichOneof("geometry")
            if geometry == "span":
                value = {"span": {"start": part.span.start, "end": part.span.end}}
            elif geometry == "boundary":
                value = {"boundary": {"position": part.boundary.position}}
            else:
                raise ValueError(f"{path}: location part has no geometry")
            parts.append({**value, "strand": part.strand})
        return [{"path": path, "type": name, "value": {"operator": message.operator, "parts": parts}}]
    if name == "Span":
        return [{"path": path, "type": name, "value": {"start": message.start, "end": message.end}}]
    if name == "Boundary":
        return [{"path": path, "type": name, "value": {"position": message.position}}]
    if name in {"ExtensionMap", "ExtensionValue", "CompressedSegment"}:
        return []
    records = []
    for field, value in message.ListFields():
        if field.message_type is None:
            continue
        if field.is_repeated:
            for index, child in enumerate(value):
                records.extend(coordinate_records(child, f"{path}.{field.name}[{index}]"))
        else:
            records.extend(coordinate_records(value, f"{path}.{field.name}"))
    return records


def main(path):
    archive = Archive.FromString(Path(path).read_bytes())
    if archive.format != "MolBench" or archive.format_version != 2:
        raise ValueError("Not a supported MolBench format-2 file")
    envelope = archive.envelope
    history = History.FromString(unpack(envelope.historyContent, "History"))
    attachments = []
    for attachment in envelope.attachments:
        data = unpack(attachment.content, attachment.name or attachment.id)
        attachments.append({"id": attachment.id, "name": attachment.name, "bytes": len(data)})
    print(json.dumps({"kind": archive.kind, "molecules": len(envelope.project.strategy.sequences),
                      "cursor": history.cursor, "steps": len(history.entries),
                      "attachments": attachments,
                      "coordinates": coordinate_records(envelope, "envelope")
                      + coordinate_records(history, "history")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(sys.argv[1])
