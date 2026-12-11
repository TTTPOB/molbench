"""Preserve SnapGene oligo metadata and biological segment read order."""

import io
from copy import deepcopy
from xml.etree import ElementTree as ET

from Bio.SeqFeature import CompoundLocation
from Bio.SeqIO import SnapGeneIO
from Bio.SeqRecord import SeqRecord


def _source_location(rangespec, strand, record, *, is_primer=False):
    location = SnapGeneIO._parse_location(rangespec, strand, record, is_primer=is_primer)
    # The mature reader splits each origin-spanning range tail first, including
    # negative ranges. Reverse only that source segment, not arbitrary INSDC joins.
    if strand == -1 and isinstance(location, CompoundLocation):
        return CompoundLocation(list(reversed(location.parts)), operator=location.operator)
    return location


def preserve_snapgene_primers(raw: bytes, record) -> None:
    # Replay mature packet handlers to associate by packet/primer/site order,
    # including ordinary Features packets. Names are not physical identities.
    native = SeqRecord(None)
    for packet_index, (kind, length, payload) in enumerate(SnapGeneIO._iterate(io.BytesIO(raw))):
        handler = SnapGeneIO._parse_dna_packet if kind == 0x15 else SnapGeneIO._packet_handlers.get(kind)
        if handler is None:
            continue
        start = len(native.features)
        handler(length, payload, native)
        if kind == 0x0A:
            for offset, source in enumerate(ET.fromstring(payload).iter('Feature'), start):
                target = record.features[offset]
                segments = [
                    segment for segment in source.iter('Segment') if segment.attrib.get('type', 'standard') != 'gap'
                ]
                source_colors = [segment.attrib['color'] for segment in segments if 'color' in segment.attrib]
                if source_colors:
                    target._molbench_annotation_metadata = {"color": source_colors[-1]}
                # Non-directional SnapGene features must not acquire a guessed forward strand.
                strand = None if source.attrib.get("directionality", "0") == "0" else target.location.strand
                # SnapGene stores segments on the forward axis; canonical parts follow biological reading order.
                if strand == -1:
                    segments.reverse()
                parts, decorations = [], []
                for segment in segments:
                    location = _source_location(segment.attrib['range'], strand, native)
                    parts.extend(location.parts)
                    decorations.extend(
                        [
                            {key: value for key, value in segment.attrib.items() if key != 'range'}
                            for _ in location.parts
                        ]
                    )
                target.location = parts[0] if len(parts) == 1 else CompoundLocation(parts, operator='join')
                target._molbench_part_metadata = decorations
            continue
        if kind != 0x05:
            continue
        xml = ET.fromstring(payload)
        offset = start
        for primer_index, primer in enumerate(xml.iter('Primer')):
            seen_locations = []
            for site in primer.iter('BindingSite'):
                source = ET.Element('Primers')
                for settings in xml.iter('HybridizationParams'):
                    source.append(deepcopy(settings))
                single_primer = ET.SubElement(source, 'Primer', primer.attrib)
                single_primer.append(deepcopy(site))
                encoded = ET.tostring(source, encoding='utf-8')
                single = SeqRecord(native.seq)
                # The mature reader owns thresholds, coordinates and strand.
                SnapGeneIO._parse_primers_packet(len(encoded), encoded, single)
                if not single.features:
                    continue
                feature = single.features[0]
                if site.attrib.get('simplified') == '1' and feature.location in seen_locations:
                    continue
                seen_locations.append(feature.location)
                target = record.features[offset]
                if target.type != feature.type or target.location != feature.location:
                    raise ValueError('SnapGene primer metadata does not match the mature parsed feature order')
                target.location = _source_location(
                    site.attrib['location'], feature.location.strand, native, is_primer=True
                )
                components = ' | '.join(
                    f"{component.attrib.get('hybridizedRange', 'unhybridized')}:{component.attrib.get('bases', '')}"
                    for component in site.iter('Component')
                )
                target.qualifiers.update(
                    {
                        'sg_primer_ref': [f'packet:{packet_index}:primer:{primer_index}'],
                        **(
                            {'sg_primer_visible': [primer.attrib['visible']]}
                            if primer.attrib.get('visible') in ('0', '1')
                            else {}
                        ),
                        'sg_bind_location': [site.attrib['location']],
                        'sg_bind_strand': [site.attrib.get('boundStrand', '0')],
                        **({'sg_components': [components]} if components else {}),
                        **({'sg_primer_sequence': [primer.attrib['sequence']]} if 'sequence' in primer.attrib else {}),
                    }
                )
                if primer.attrib.get('sequence'):
                    target._molbench_annotation_metadata = {
                        "bases": primer.attrib['sequence'],
                        "primerDisplayMode": "source-footprint-only",
                        "snapgenePrimerRef": f'packet:{packet_index}:primer:{primer_index}',
                        "provenance": "snapgene",
                        "molbench_hidden": primer.attrib.get('visible') == '0',
                    }
                offset += 1
        if offset != len(native.features):
            raise ValueError('SnapGene primer metadata does not match the mature parsed site count')
