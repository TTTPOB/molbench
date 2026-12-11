"""EBIC (Enrichment By Insertion and Cloning) primer design on padded homology arms."""

from Bio.SeqFeature import SimpleLocation
from pydna.dseqrecord import Dseqrecord
from pydna.primer import Primer

from ..primer3_functions import PrimerDesignSettings, primer3_design_primers
from .primer_design_settings import AMANDA_SETTINGS, EbicPrimer3Settings

adapter_left_fwd = 'ataGGTCTCtGGAG'
adapter_left_rvs = 'ataGGTCTCtCATT'
adapter_right_fwd = 'ataGGTCTCtGCTT'
adapter_right_rvs = 'ataGGTCTCtAGCG'
default_settings = PrimerDesignSettings()


def default_ebic_settings() -> EbicPrimer3Settings:
    """Provide independent instances of the framework defaults to callers."""
    return EbicPrimer3Settings()


def ebic_primers(
    input_seq: Dseqrecord,
    location: SimpleLocation,
    max_inside: int,
    max_outside: int,
    target_tm: float,
    target_tm_tolerance: float,
    padding_left: int = 1000,
    padding_right: int = 1000,
    settings: PrimerDesignSettings = default_settings,
    ebic_settings: EbicPrimer3Settings | None = None,
) -> tuple[Primer, Primer, Primer, Primer]:
    """Design the four EBIC primers amplifying both homology arms flanking the target insertion site.

    The insertion site is currently the ROI on input_seq. Each side's window is the padded
    fraction of the template around the site; Primer3 designs an annealing pair per side
    inside the window, the BsaI adapter joins on the 5' end of each primer and only the
    annealing region becomes the footprint of the returned primers.
    """
    ebic = ebic_settings or default_ebic_settings()
    if location is None or len(getattr(location, 'parts', [])) != 1:
        raise ValueError('The EBIC insertion site must be a single contiguous span.')
    edge_left = int(location.start) - padding_left
    edge_right = int(location.end) + padding_right
    if max_inside < 0 or max_outside < 0:
        raise ValueError('max_inside and max_outside must not be negative.')
    if target_tm_tolerance < 0:
        raise ValueError('target_tm_tolerance must not be negative.')
    if padding_left <= max_outside or padding_left < 100:
        raise ValueError('padding_left must exceed max_outside and be at least 100 bp.')
    if padding_right <= max_outside or padding_right < 100:
        raise ValueError('padding_right must exceed max_outside and be at least 100 bp.')
    if edge_left < 0 or edge_right > len(input_seq):
        raise ValueError('The template is too short for the padding.')

    template_seq = str(input_seq.seq[edge_left:edge_right])
    inside_edge_left = padding_left + max_inside
    inside_edge_right = padding_right + max_inside
    outside_edge_left = padding_left - max_outside

    left_template = template_seq[:inside_edge_left]
    right_template = template_seq[-inside_edge_right:]

    seq_args_left = {
        'SEQUENCE_PRIMER_PAIR_OK_REGION_LIST': (
            f'0,{int(padding_left / 2)},{outside_edge_left},{max_outside + max_inside}'
        ),
    }
    seq_args_right = {
        'SEQUENCE_PRIMER_PAIR_OK_REGION_LIST': (
            f'0,{max_outside + max_inside},{len(right_template) - int(padding_right / 2)},{int(padding_right / 2)}'
        ),
    }

    global_args = {**AMANDA_SETTINGS, **ebic.to_primer3_global_args()}
    global_args['PRIMER_OPT_TM'] = target_tm
    global_args['PRIMER_MIN_TM'] = target_tm - target_tm_tolerance
    global_args['PRIMER_MAX_TM'] = target_tm + target_tm_tolerance
    global_args['PRIMER_SALT_MONOVALENT'] = settings.primer_salt_monovalent
    global_args['PRIMER_SALT_DIVALENT'] = settings.primer_salt_divalent
    global_args['PRIMER_DNA_CONC'] = settings.primer_dna_conc
    global_args['PRIMER_DNTP_CONC'] = settings.primer_dntp_conc
    global_args_left = dict(global_args)
    global_args_right = dict(global_args)
    global_args_left['PRIMER_PRODUCT_SIZE_RANGE'] = [[max(100, padding_left - 100), padding_left]]
    global_args_right['PRIMER_PRODUCT_SIZE_RANGE'] = [[max(100, padding_right - 100), padding_right]]

    report_left = primer3_design_primers(left_template, seq_args_left, global_args_left)
    report_right = primer3_design_primers(right_template, seq_args_right, global_args_right)

    def explain(report: dict, side: str) -> str:
        reason = report.get('PRIMER_PAIR_EXPLAIN') or report.get(f'PRIMER_{side.upper()}_EXPLAIN')
        return (
            f'{side} arm could not be designed: {reason}'
            if reason
            else (f'{side} arm could not be designed: Primer3 returned no usable pair.')
        )

    if report_left.get('PRIMER_PAIR_NUM_RETURNED', 0) < 1:
        raise ValueError(explain(report_left, 'Left'))
    if report_right.get('PRIMER_PAIR_NUM_RETURNED', 0) < 1:
        raise ValueError(explain(report_right, 'Right'))

    primer_names = ['left_fwd', 'left_rvs', 'right_fwd', 'right_rvs']
    primer_seqs = [
        adapter_left_fwd + report_left['PRIMER_LEFT'][0]['SEQUENCE'],
        adapter_left_rvs + report_left['PRIMER_RIGHT'][0]['SEQUENCE'],
        adapter_right_fwd + report_right['PRIMER_LEFT'][0]['SEQUENCE'],
        adapter_right_rvs + report_right['PRIMER_RIGHT'][0]['SEQUENCE'],
    ]
    footprints = [
        len(report_left['PRIMER_LEFT'][0]['SEQUENCE']),
        len(report_left['PRIMER_RIGHT'][0]['SEQUENCE']),
        len(report_right['PRIMER_LEFT'][0]['SEQUENCE']),
        len(report_right['PRIMER_RIGHT'][0]['SEQUENCE']),
    ]
    return tuple(
        Primer(primer_seqs[index], name=primer_names[index], footprint=footprints[index]) for index in range(4)
    )
