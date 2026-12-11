export const EBIC_PRIMER_DEFAULTS = {
  primer_min_size: 17,
  primer_opt_size: 22,
  primer_max_size: 30,
  primer_min_gc: 35.0,
  primer_max_gc: 65.0,
  primer_gc_clamp: 1,
  primer_max_poly_x: 4,
  primer_pair_max_diff_tm: 5.0,
  primer_max_self_any: 47.0,
  primer_max_self_end: 47.0,
  primer_max_hairpin: 47.0,
} as const;

export type EbicPrimerDefaults = typeof EBIC_PRIMER_DEFAULTS;
export type EbicPrimerSettingKey = keyof EbicPrimerDefaults;
