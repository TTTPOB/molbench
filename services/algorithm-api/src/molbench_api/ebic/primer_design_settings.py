"""Primer3 thermodynamic defaults for EBIC primer design with editable overrides."""

from pydantic import BaseModel, Field, model_validator

from molbench_api.schema_generated import EBIC_PRIMER_DEFAULTS

AMANDA_SETTINGS: dict[str, object] = {
    'PRIMER_OPT_TM': 61,  # Optimal Tm: all primers ideally run on the same plate (58-64 C).
    'PRIMER_MIN_TM': 58,  # Minimum Tm.
    'PRIMER_MAX_TM': 64,  # Maximum Tm.
    'PRIMER_PAIR_MAX_DIFF_TM': EBIC_PRIMER_DEFAULTS['primer_pair_max_diff_tm'],  # Maximum Tm difference within a pair.
    'PRIMER_SALT_MONOVALENT': 50.0,  # 50 mM NaCl.
    'PRIMER_SALT_DIVALENT': 1.5,  # 1.5 mM MgCl2.
    'PRIMER_DNA_CONC': 500.0,  # 500 nM primer concentration.
    'PRIMER_MIN_SIZE': EBIC_PRIMER_DEFAULTS['primer_min_size'],  # Minimum primer length.
    'PRIMER_MAX_SIZE': EBIC_PRIMER_DEFAULTS['primer_max_size'],  # Maximum primer length.
    'PRIMER_OPT_SIZE': EBIC_PRIMER_DEFAULTS['primer_opt_size'],  # Typical optimal size.
    'PRIMER_MIN_GC': EBIC_PRIMER_DEFAULTS['primer_min_gc'],  # Minimum GC content percentage.
    'PRIMER_MAX_GC': EBIC_PRIMER_DEFAULTS['primer_max_gc'],  # Maximum GC content percentage.
    'PRIMER_GC_CLAMP': EBIC_PRIMER_DEFAULTS['primer_gc_clamp'],  # Number of GC bases required at the 3' end.
    'PRIMER_PRODUCT_SIZE_RANGE': [[900, 1000]],  # ~950 bp homologous arms, replaced per side.
    'PRIMER_MAX_POLY_X': EBIC_PRIMER_DEFAULTS['primer_max_poly_x'],  # Maximum repetitions of a single nucleotide.
    'PRIMER_MAX_SELF_ANY': EBIC_PRIMER_DEFAULTS[
        'primer_max_self_any'
    ],  # Self-dimer/heterodimer thermodynamic threshold.
    'PRIMER_MAX_SELF_END': EBIC_PRIMER_DEFAULTS['primer_max_self_end'],
    'PRIMER_MAX_HAIRPIN': EBIC_PRIMER_DEFAULTS['primer_max_hairpin'],  # Hairpin thermodynamic threshold.
    'PRIMER_NUM_RETURN': 1,  # Return only one primer pair per side.
}

# Specificity against other sites in the genome stays an external check (for example BLAST);
# thermodynamic defaults above must not encode it.


class EbicPrimer3Settings(BaseModel):
    """EBIC design defaults, shown pre-filled in the workbench and overridable per request."""

    primer_min_size: int = Field(int(EBIC_PRIMER_DEFAULTS['primer_min_size']), ge=1)
    primer_opt_size: int = Field(int(EBIC_PRIMER_DEFAULTS['primer_opt_size']), ge=1)
    primer_max_size: int = Field(int(EBIC_PRIMER_DEFAULTS['primer_max_size']), ge=1)
    primer_min_gc: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_min_gc']), ge=0, le=100)
    primer_max_gc: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_max_gc']), ge=0, le=100)
    primer_gc_clamp: int = Field(int(EBIC_PRIMER_DEFAULTS['primer_gc_clamp']), ge=0)
    primer_max_poly_x: int = Field(int(EBIC_PRIMER_DEFAULTS['primer_max_poly_x']), ge=0)
    primer_pair_max_diff_tm: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_pair_max_diff_tm']), ge=0)
    primer_max_self_any: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_max_self_any']), ge=0)
    primer_max_self_end: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_max_self_end']), ge=0)
    primer_max_hairpin: float = Field(float(EBIC_PRIMER_DEFAULTS['primer_max_hairpin']), ge=0)

    def to_primer3_global_args(self) -> dict:
        """Return the matching PRIMER_* global-argument dictionary, defaulting to amanda_settings."""
        return {
            'PRIMER_MIN_SIZE': self.primer_min_size,
            'PRIMER_OPT_SIZE': self.primer_opt_size,
            'PRIMER_MAX_SIZE': self.primer_max_size,
            'PRIMER_MIN_GC': self.primer_min_gc,
            'PRIMER_MAX_GC': self.primer_max_gc,
            'PRIMER_GC_CLAMP': self.primer_gc_clamp,
            'PRIMER_MAX_POLY_X': self.primer_max_poly_x,
            'PRIMER_PAIR_MAX_DIFF_TM': self.primer_pair_max_diff_tm,
            'PRIMER_MAX_SELF_ANY': self.primer_max_self_any,
            'PRIMER_MAX_SELF_END': self.primer_max_self_end,
            'PRIMER_MAX_HAIRPIN': self.primer_max_hairpin,
            'PRIMER_NUM_RETURN': 1,
        }

    @model_validator(mode='after')
    def check_size_and_gc_bounds(self) -> 'EbicPrimer3Settings':
        if self.primer_min_gc > self.primer_max_gc:
            raise ValueError('primer_min_gc must not exceed primer_max_gc.')
        if not self.primer_min_size <= self.primer_opt_size <= self.primer_max_size:
            raise ValueError('primer sizes must satisfy primer_min_size <= primer_opt_size <= primer_max_size.')
        return self


default_ebic_settings = EbicPrimer3Settings()
