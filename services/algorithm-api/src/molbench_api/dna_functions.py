from fastapi import HTTPException
from urllib.parse import quote, urljoin
import math
import asyncio
from starlette.concurrency import run_in_threadpool
from Bio.Restriction.Restriction import RestrictionBatch
from Bio.Seq import reverse_complement
from Bio.SeqRecord import SeqRecord
from Bio.SeqIO import SnapGeneIO
from .schema_generated import Chromatogram, ChromatogramTrace
from copy import deepcopy
import base64
from pydna.dseqrecord import Dseqrecord
from pydna.dseq import Dseq
from opencloning_linkml.datamodel import (
    SequenceFileFormat,
)
from pydna.opencloning_models import (
    AddgeneIdSource,
    OpenDNACollectionsSource,
    SEVASource,
    SnapGenePlasmidSource,
    WekWikGeneIdSource,
    BenchlingUrlSource,
    IGEMSource,
    EuroscarfSource,
)

from bs4 import BeautifulSoup
from pydna.common_sub_strings import common_sub_strings
from pydna.opencloning_models import OligoHybridizationSource, SourceInput
from molbench_api.primers import IUPAC_DNA, IUPAC_UNION
from Bio.SeqIO import parse as seqio_parse
from pydna.parsers import parse as pydna_parse
import io

from molbench_api.catalogs import iGEM2024_catalog, openDNA_collections_catalog, seva_catalog, snapgene_catalog
from . import app_settings
from .http_client import get_http_client
from .ncbi_requests import get_genbank_sequence
from .snapgene_primer_metadata import preserve_snapgene_primers
from typing import Callable


class AddgeneClientManager:
    def __init__(self):
        self._client = None
        self._client_loop = None
        self._login_lock = asyncio.Lock()
        self._base_url = 'https://www.addgene.org'
        self._login_url = 'https://www.addgene.org/users/login/'

    async def get_client(self):
        running_loop = asyncio.get_running_loop()
        if self._client is None or self._client_loop is not running_loop:
            self._client = get_http_client()
            self._client_loop = running_loop
        return self._client

    async def get_page(self, addgene_id: str) -> BeautifulSoup:
        url = f'{self._base_url}/{addgene_id}/sequences/'
        resp = await (await self.get_client()).get(url)
        if resp.status_code >= 500:
            raise HTTPException(502, f'Addgene upstream returned HTTP {resp.status_code}')
        if resp.status_code == 404:
            raise HTTPException(404, 'wrong addgene id')
        bs, anonymous = await run_in_threadpool(_parse_addgene_page, resp.content)
        if anonymous:
            resp = await self.login_and_get(f'/{addgene_id}/sequences/')
            bs, anonymous = await run_in_threadpool(_parse_addgene_page, resp.content)
            if not anonymous:
                return bs
            raise HTTPException(  # pragma: no cover
                503,
                'could not access Addgene sequences with the current session. Check MOLBENCH_SECRETS__ADDGENE_USERNAME/MOLBENCH_SECRETS__ADDGENE_PASSWORD and ensure your access complies with Addgene Terms of Use. For more information, see README.md.',
            )
        else:  # pragma: no cover
            # This cannot be reached in the tests because it re-logs every time
            return bs

    async def login_and_get(self, redirect_url: str):
        addgene_username = app_settings.settings.secrets.addgene_username
        addgene_password = app_settings.settings.secrets.addgene_password
        if addgene_username is None or addgene_password is None:
            raise HTTPException(
                503,
                'Addgene access requires credentials. Please set MOLBENCH_SECRETS__ADDGENE_USERNAME and MOLBENCH_SECRETS__ADDGENE_PASSWORD environment '
                'variables and ensure your use complies with Addgene Terms of Use. For more information, see README.md.',
            )

        async with self._login_lock:
            addgene_client = await self.get_client()
            login_page_response = await addgene_client.get(self._login_url)
            if login_page_response.status_code >= 500:
                raise HTTPException(502, f'Addgene upstream returned HTTP {login_page_response.status_code}')
            csrf_token = await run_in_threadpool(_addgene_login_token, login_page_response.content)

            login_payload = {
                'username': addgene_username,
                'password': addgene_password,
                'csrfmiddlewaretoken': csrf_token,
                'next': redirect_url,
            }
            login_response = await addgene_client.post(
                self._login_url, data=login_payload, headers={'Referer': self._login_url}, follow_redirects=True
            )
            if login_response.status_code >= 400:  # pragma: no cover
                raise HTTPException(503, 'could not log in to Addgene')
            return login_response


_addgene_manager = AddgeneClientManager()


def _has_addgene_anonymous_sequence_alert(soup: BeautifulSoup) -> bool:
    return soup.find(class_='anonymous-user-sequence-alert') is not None


def _parse_addgene_page(content):
    soup = BeautifulSoup(content, 'html.parser')
    return soup, _has_addgene_anonymous_sequence_alert(soup)


def _addgene_login_token(content):
    soup = BeautifulSoup(content, 'html.parser')
    token = soup.find('input', attrs={'name': 'csrfmiddlewaretoken'})
    if token is None or token.get('value') is None:  # pragma: no cover
        raise HTTPException(503, 'could not retrieve Addgene login token')
    return token['value']


def _parse_sequence_response(response, format):
    if format == SequenceFileFormat('snapgene'):
        return custom_file_parser(io.BytesIO(response.content), format)
    return custom_file_parser(io.StringIO(response.text), format)


def get_invalid_enzyme_names(enzyme_names_list: list[str | None]) -> list[str]:
    rest_batch = RestrictionBatch()
    invalid_names = list()
    for name in enzyme_names_list:
        # Empty enzyme names are the natural edges of the molecule
        if name is not None:
            try:
                rest_batch.format(name)
            except ValueError:
                invalid_names.append(name)
    return invalid_names


async def get_sequences_from_file_url(
    url: str,
    format: SequenceFileFormat = SequenceFileFormat('genbank'),
    params: dict | None = None,
    headers: dict | None = None,
    get_function: None | Callable = None,
) -> list[Dseqrecord]:

    if get_function is None:
        async with get_http_client() as client:
            resp = await client.get(url, params=params, headers=headers)
    else:
        resp = await get_function(url, params=params, headers=headers)

    if math.floor(resp.status_code / 100) == 5:
        raise HTTPException(503, 'the external server (not MolBench) returned an error')
    elif math.floor(resp.status_code / 100) != 2:
        raise HTTPException(404, 'file requested from url not found')
    try:
        return await run_in_threadpool(_parse_sequence_response, resp, format)
    except ValueError as e:
        raise HTTPException(400, f'{e}') from e


async def request_from_snapgene(plasmid_set: dict, plasmid_name: str) -> Dseqrecord:
    if plasmid_set not in snapgene_catalog:
        raise HTTPException(404, 'invalid plasmid set')
    if plasmid_name not in snapgene_catalog[plasmid_set]:
        raise HTTPException(404, f'{plasmid_name} is not part of {plasmid_set}')
    url = f'https://www.snapgene.com/local/fetch.php?set={plasmid_set}&plasmid={plasmid_name}'
    seqs = await get_sequences_from_file_url(url, SequenceFileFormat('snapgene'))
    seq = seqs[0]
    seq.name = plasmid_name
    seq.source = SnapGenePlasmidSource(repository_id=f'{plasmid_set}/{plasmid_name}')
    return seq


def _addgene_sequence_info(bs, repository_id):
    # Get a span.material-name from the soup, see https://github.com/OpenCloning/OpenCloning_backend/issues/182
    plasmid_name = bs.find('span', class_='material-name').text.replace(' ', '_')

    # Find the link to either the addgene-full (preferred) or depositor-full (secondary)
    for addgene_sequence_type in ['depositor-full', 'addgene-full']:
        if bs.find(id=addgene_sequence_type) is not None:
            sequence_links = bs.find(id=addgene_sequence_type).find_all(class_='genbank-file-download')
            sequence_file_url = sequence_links[0].get('href')
            sequence_file_url = urljoin('https://www.addgene.org', sequence_file_url)
            break
    else:
        raise HTTPException(
            404,
            f'The requested plasmid does not have full sequences, see https://www.addgene.org/{repository_id}/sequences/',
        )

    return plasmid_name, sequence_file_url, addgene_sequence_type


def _addgene_record(file_response, plasmid_name, repository_id, sequence_file_url, addgene_sequence_type):
    dseqr = _parse_sequence_response(file_response, SequenceFileFormat('genbank'))[0]

    dseqr.name = plasmid_name
    dseqr.source = AddgeneIdSource(
        repository_id=repository_id,
        sequence_file_url=sequence_file_url,
        addgene_sequence_type=addgene_sequence_type,
    )
    return dseqr


async def request_from_addgene(repository_id: str) -> Dseqrecord:
    bs = await _addgene_manager.get_page(repository_id)
    addgene_client = await _addgene_manager.get_client()
    plasmid_name, sequence_file_url, addgene_sequence_type = await run_in_threadpool(
        _addgene_sequence_info, bs, repository_id
    )

    try:
        file_response = await addgene_client.get(sequence_file_url, follow_redirects=True)
    except HTTPException:  # pragma: no cover
        await _addgene_manager.login_and_get('')
        file_response = await addgene_client.get(sequence_file_url, follow_redirects=True)
        if file_response.status_code != 200:
            raise HTTPException(503, 'Failed to download sequence file from Addgene')

    if file_response.status_code >= 500:
        raise HTTPException(502, f'Addgene upstream returned HTTP {file_response.status_code}')
    return await run_in_threadpool(
        _addgene_record, file_response, plasmid_name, repository_id, sequence_file_url, addgene_sequence_type
    )


def _wekwikgene_sequence_info(content):
    soup = BeautifulSoup(content, 'html.parser')
    # Get the sequence file URL from the page
    sequence_file_url = soup.find('a', text=lambda x: x and 'Download Sequence' in x).get('href')
    sequence_name = soup.find('h1', class_='plasmid__info__name').text.replace(' ', '_')
    return sequence_file_url, sequence_name


async def request_from_wekwikgene(repository_id: str) -> Dseqrecord:
    url = f'https://wekwikgene.wllsb.edu.cn/plasmids/{repository_id}'
    async with get_http_client() as client:
        resp = await client.get(url)
    if resp.status_code == 404:
        raise HTTPException(404, 'invalid wekwikgene id')
    if resp.status_code != 200:
        raise HTTPException(502, f'WekWikGene upstream returned HTTP {resp.status_code}')
    sequence_file_url, sequence_name = await run_in_threadpool(_wekwikgene_sequence_info, resp.content)
    seq = (await get_sequences_from_file_url(sequence_file_url, 'snapgene'))[0]
    seq.name = sequence_name
    seq.source = WekWikGeneIdSource(repository_id=repository_id, sequence_file_url=sequence_file_url)
    return seq


async def get_seva_plasmid(repository_id: str) -> Dseqrecord:
    if repository_id not in seva_catalog:
        raise HTTPException(404, 'invalid SEVA id')
    link = seva_catalog[repository_id]
    if 'http' not in link:
        seq = await get_genbank_sequence(link)
    else:
        seqs = await get_sequences_from_file_url(link)
        seq = seqs[0]

    if not seq.circular:
        seq = await run_in_threadpool(seq.looped)
    seq.name = repository_id
    sequence_file_url = link if 'http' in link else f'https://www.ncbi.nlm.nih.gov/nuccore/{link}'
    seq.source = SEVASource(repository_id=repository_id, sequence_file_url=sequence_file_url)
    return seq


async def get_sequence_from_benchling_url(url: str) -> Dseqrecord:
    dseqs = await get_sequences_from_file_url(url)
    dseq = dseqs[0]
    dseq.source = BenchlingUrlSource(repository_id=url)
    return dseq


def correct_name(dseq: Dseqrecord):
    # Can set the name from keyword if locus is set to Exported
    if dseq.name.lower() == 'exported' and dseq.locus.lower() == 'exported' and 'keywords' in dseq.annotations:
        dseq.name = dseq.annotations['keywords'][0].replace(' ', '_')


def oligonucleotide_hybridization_overhangs(
    fwd_oligo_seq: str, rvs_oligo_seq: str, minimal_annealing: int
) -> list[int]:
    """
    Returns possible overhangs between two oligos, and returns an error if mismatches are found.

    see https://github.com/OpenCloning/OpenCloning_backend/issues/302 for notation

    """
    fwd, partner = fwd_oligo_seq.upper(), reverse_complement(rvs_oligo_seq.upper())
    if any(base not in 'ACGT' for base in fwd + partner):
        # A degenerate alignment is possible only if every opposed pair has at
        # least one complementary realization. Never select a concrete variant.
        matches = []
        for offset in range(-len(fwd) + minimal_annealing, len(partner) - minimal_annealing + 1):
            start_fwd, start_partner = max(0, -offset), max(0, offset)
            length = min(len(fwd) - start_fwd, len(partner) - start_partner)
            if length >= minimal_annealing and all(
                IUPAC_DNA[fwd[start_fwd + index]] & IUPAC_DNA[partner[start_partner + index]]
                for index in range(length)
            ):
                matches.append((start_fwd, start_partner, length))
        matches.sort(key=lambda match: (-match[2], match[0], match[1]))
    else:
        matches = common_sub_strings(fwd.lower(), partner.lower(), minimal_annealing)

    for pos_fwd, pos_rvs, length in matches:
        if (pos_fwd != 0 and pos_rvs != 0) or (
            pos_fwd + length < len(fwd_oligo_seq) and pos_rvs + length < len(rvs_oligo_seq)
        ):
            raise ValueError('The oligonucleotides can anneal with mismatches')

    # Return possible overhangs
    return [pos_rvs - pos_fwd for pos_fwd, pos_rvs, length in matches]


def oligonucleotide_hybridization(fwd_primer, rvs_primer, minimal_annealing: int) -> list[Dseqrecord]:
    """Anneal IUPAC oligos, retaining uncertainty in Dseq's complementary-pair representation."""
    fwd, partner = str(fwd_primer.seq), reverse_complement(str(rvs_primer.seq))
    products = []
    for offset in oligonucleotide_hybridization_overhangs(fwd, str(rvs_primer.seq), minimal_annealing):
        watson, crick_rc = list(fwd), list(partner)
        start_fwd, start_partner = max(0, -offset), max(0, offset)
        length = min(len(fwd) - start_fwd, len(partner) - start_partner)
        for index in range(length):
            w, c = start_fwd + index, start_partner + index
            if watson[w].upper() != crick_rc[c].upper():
                # Dseq cannot encode two different ambiguity symbols at a paired
                # column. The union retains every input possibility, notably N.
                base = IUPAC_UNION[IUPAC_DNA[watson[w].upper()] | IUPAC_DNA[crick_rc[c].upper()]]
                watson[w] = crick_rc[c] = base
        source = OligoHybridizationSource(
            overhang_crick_3prime=offset,
            input=[SourceInput(sequence=fwd_primer), SourceInput(sequence=rvs_primer)],
        )
        products.append(
            Dseqrecord(
                Dseq(''.join(watson), reverse_complement(''.join(crick_rc)), ovhg=offset),
                source=source,
                features=[feature._shift(max(0, offset)) for feature in fwd_primer.features]
                + [feature._flip(len(rvs_primer))._shift(max(0, -offset)) for feature in rvs_primer.features],
            )
        )
    return products


def parse(file_streamer: io.BytesIO | io.StringIO, sequence_file_format: SequenceFileFormat) -> list[Dseqrecord]:
    if sequence_file_format == 'snapgene-protein':
        return [_snapgene_protein(file_streamer)]
    if sequence_file_format == SequenceFileFormat('genbank'):
        return pydna_parse(file_streamer.read(), is_path=False)
    else:
        return seqio_parse(file_streamer, sequence_file_format)


def custom_file_parser(
    file_streamer: io.BytesIO | io.StringIO,
    sequence_file_format: SequenceFileFormat,
    circularize: bool = False,
    *,
    is_protein: bool = False,
) -> list[Dseqrecord]:
    """
    Parse a file with SeqIO.parse (specifying the format and using the topology annotation to determine circularity).

    If the format is genbank and the parsing of the LOCUS line fails, fallback to custom regex-based parsing.
    """

    out = list()
    snapgene_bytes = None
    if sequence_file_format in ('snapgene', 'snapgene-protein'):
        snapgene_bytes = file_streamer.read()
        file_streamer.seek(0)

    with file_streamer as handle:
        for parsed_seq in parse(handle, sequence_file_format):
            is_circular = circularize or (
                'topology' in parsed_seq.annotations.keys() and parsed_seq.annotations['topology'] == 'circular'
            )
            chromatogram = None
            if sequence_file_format == 'abi':
                chromatogram = _abi_chromatogram(parsed_seq)
                parsed_seq.annotations.pop('abif_raw', None)
                parsed_seq.annotations = {
                    key: {"encoding": "base64", "value": base64.b64encode(value).decode("ascii")}
                    if isinstance(value, bytes)
                    else value
                    for key, value in parsed_seq.annotations.items()
                }
            elif sequence_file_format == 'fastq':
                chromatogram = Chromatogram(
                    qualNums=parsed_seq.letter_annotations['phred_quality'], baseCalls=list(str(parsed_seq.seq))
                )
            if is_protein:
                parsed_seq.annotations['molecule_type'] = 'protein'
            molecule_type = parsed_seq.annotations.get('molecule_type', 'DNA').lower()
            if 'protein' in molecule_type or 'rna' in molecule_type:
                record = parsed_seq
                if circularize:
                    record.annotations['topology'] = 'circular'
            else:
                record = Dseqrecord(parsed_seq, circular=is_circular)
                record.annotations = deepcopy(parsed_seq.annotations)
                record.annotations.setdefault('molecule_type', 'DNA')
                correct_name(record)
            if chromatogram is not None:
                record._molbench_chromatogram = chromatogram
            out.append(record)

    if len(out) == 0:
        raise ValueError('No sequences found in file')
    if snapgene_bytes is not None:
        preserve_snapgene_primers(snapgene_bytes, out[0])
    return out


def _euroscarf_sequence_url(response, url):
    html = response.text
    # Use beautifulsoup to parse the html
    soup = BeautifulSoup(html, 'html.parser')
    # Identify if it's an error (seems to be a php error log without a body tag)
    body_tag = soup.find('body')
    if body_tag is None:
        if 'Call to a member function getName()' in html:
            raise HTTPException(404, 'invalid euroscarf id')
        else:
            msg = f'Could not retrieve plasmid details, double-check the euroscarf site: {url}'
            raise HTTPException(503, msg)
    # Get the download link
    subpath = soup.find('a', href=lambda x: x and x.startswith('files/dna'))
    if subpath is None:
        msg = f'Could not retrieve plasmid details, double-check the euroscarf site: {url}'
        raise HTTPException(503, msg)
    genbank_url = f'http://www.euroscarf.de/{subpath.get("href")}'
    return genbank_url


async def get_sequence_from_euroscarf_url(plasmid_id: str) -> Dseqrecord:
    url = f'http://www.euroscarf.de/plasmid_details.php?accno={plasmid_id}'
    async with get_http_client() as client:
        resp = await client.get(url)

    genbank_url = await run_in_threadpool(_euroscarf_sequence_url, resp, url)
    seq = (await get_sequences_from_file_url(genbank_url))[0]
    # Sometimes the files do not contain correct topology information, so we loop them
    if not seq.circular:
        seq = await run_in_threadpool(seq.looped)
    seq.source = EuroscarfSource(repository_id=plasmid_id)
    return seq


def _open_dna_plasmid(collection_name, plasmid_id):
    if collection_name not in openDNA_collections_catalog:
        raise HTTPException(404, 'invalid openDNA collections collection')
    plasmid = next((item for item in openDNA_collections_catalog[collection_name] if item['id'] == plasmid_id), None)
    if plasmid is None:
        raise HTTPException(404, f'plasmid {plasmid_id} not found in {collection_name}')

    path = quote(plasmid['path'])
    url = f'https://assets.opencloning.org/open-dna-collections/{path}'
    return plasmid, url


async def get_sequence_from_openDNA_collections(collection_name: str, plasmid_id: str) -> Dseqrecord:
    plasmid, url = await run_in_threadpool(_open_dna_plasmid, collection_name, plasmid_id)
    seqs = await get_sequences_from_file_url(url)
    seq = seqs[0]
    seq.name = plasmid['name'] if plasmid['name'] is not None else plasmid_id
    seq.source = OpenDNACollectionsSource(repository_id=f'{collection_name}/{plasmid_id}', sequence_file_url=url)
    return seq


def _igem_sequence_url(part, backbone):
    all_plasmids = [item for collection in iGEM2024_catalog.values() for item in collection]
    plasmid = next((item for item in all_plasmids if item['part'] == part and item['backbone'] == backbone), None)
    if plasmid is None:
        raise HTTPException(404, f'plasmid {part}-{backbone} not found in iGEM 2024')
    url = f'https://assets.opencloning.org/annotated-igem-distribution/results/plasmids/{plasmid["id"]}.gb'
    return url


async def get_sequence_from_iGEM2024(part: str, backbone: str) -> Dseqrecord:
    url = await run_in_threadpool(_igem_sequence_url, part, backbone)
    seqs = await get_sequences_from_file_url(url)
    seq = seqs[0]
    seq.name = f'{part}-{backbone}'
    seq.source = IGEMSource(repository_id=f'{part}-{backbone}', sequence_file_url=url)
    return seq


def _snapgene_protein(stream):
    """Adapt the protein packet only; mature Biopython owns framing and every other packet."""
    packets = iter(SnapGeneIO._iterate(stream))
    cookie = next(packets, None)
    if cookie is None or cookie[0] != 9 or cookie[1] != 14 or cookie[2][:8] != b"SnapGene":
        raise ValueError("Not a SnapGene file")
    record = SeqRecord(None)
    for kind, length, payload in packets:
        handler = SnapGeneIO._parse_dna_packet if kind == 0x15 else SnapGeneIO._packet_handlers.get(kind)
        if handler is not None:
            handler(length, payload, record)
    if record.seq is None:
        raise ValueError("No protein sequence packet in file")
    record.annotations["molecule_type"] = "protein"
    return record


def _abi_chromatogram(record) -> Chromatogram:
    raw = record.annotations['abif_raw']
    order = raw.get('FWO_1', b'GATC').decode('ascii')
    traces = {f"{base.lower()}Trace": list(raw[f'DATA{index + 9}']) for index, base in enumerate(order)}
    positions = list(raw.get('PLOC2', raw.get('PLOC1', ())))
    edges = (
        [0]
        + [math.ceil((left + right) / 2) for left, right in zip(positions, positions[1:])]
        + [len(traces['aTrace'])]
    )
    if len(edges) > 2:
        if edges[1] - edges[0] > edges[2] - edges[1]:
            edges[0] = edges[1] - (edges[2] - edges[1])
        if edges[-1] - edges[-2] > edges[-2] - edges[-3]:
            edges[-1] = edges[-2] + (edges[-2] - edges[-3]) + 1
    quality = record.letter_annotations.get('phred_quality', [])
    return Chromatogram(
        **traces,
        basePos=positions,
        baseCalls=list(str(record.seq)),
        baseTraces=[
            ChromatogramTrace(**{key: trace[start:end] for key, trace in traces.items()})
            for start, end in zip(edges, edges[1:])
        ],
        **({'qualNums': list(quality)} if any(value not in (0, 1) for value in quality) else {}),
    )


def read_sequence_bytes(raw: bytes, filename: str, file_format: str | None = None, circularize=False):
    """One file parse path shared by import and read/verification endpoints."""
    if file_format is None:
        extension = filename.rsplit('.', 1)[-1].lower()
        file_format = {
            'gb': 'genbank',
            'gbk': 'genbank',
            'genbank': 'genbank',
            'ape': 'genbank',
            'dna': 'snapgene',
            'prot': 'snapgene-protein',
            'fa': 'fasta',
            'fas': 'fasta',
            'fasta': 'fasta',
            'fna': 'fasta',
            'ffn': 'fasta',
            'faa': 'fasta',
            'embl': 'embl',
            'ab1': 'abi',
            'abi': 'abi',
            'fastq': 'fastq',
            'fq': 'fastq',
        }.get(extension)
        if file_format is None:
            text = raw.decode('utf-8-sig', errors='replace').lstrip()
            if text.startswith('LOCUS'):
                file_format = 'genbank'
            elif text.startswith('>'):
                file_format = 'fasta'
            elif text.startswith('ID '):
                file_format = 'embl'
            elif text.startswith('@'):
                file_format = 'fastq'
            elif text and all(base.upper() in 'ACGTRYSWKMBDHVN' for base in ''.join(text.split())):
                file_format = 'fasta'
                raw = f'>{filename}\n{text}'.encode()
            else:
                raise ValueError('Cannot determine the sequence file format')
    stream = (
        io.BytesIO(raw)
        if file_format in ('snapgene', 'snapgene-protein', 'abi')
        else io.StringIO(raw.decode('utf-8-sig', errors='replace'))
    )
    records = custom_file_parser(stream, file_format, circularize, is_protein=filename.lower().endswith(".faa"))
    if filename.lower().endswith('.faa'):
        for record in records:
            record.annotations['molecule_type'] = 'protein'
    return records
