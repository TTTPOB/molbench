/* OpenCloning maintenance of primer3-py 2.3.0 (Primer3-derived 2.6.1).
 * GPL-2.0-or-later, like the including THAL sources. See README.md for
 * the fixed-table entropy-domain proof and the technical, not physical, limits.
 */
#ifndef OPENCLONING_THAL_LIMITS_H
#define OPENCLONING_THAL_LIMITS_H

#define THAL_IMPLEMENTATION_VERSION "2.3.0+opencloning.1"
#define THAL_PARAMETER_SET "primer3-2.6.1-default"
#ifndef THAL_MAX_ALIGN
#define THAL_MAX_ALIGN 1000
#endif
#ifndef THAL_MAX_SEQ
#define THAL_MAX_SEQ 10000
#endif
#define THAL_MAX_LOOP 30

/* Each transition adds <=3 default-table terms and <30 asymmetry units;
 * END5 joins disjoint prefix/inner intervals, rather than duplicating residues.
 * 16 terms per consumed residue (including both ends) conservatively covers
 * all stored and temporary structural entropies. No salt/concentration term
 * is persisted in these DP states. Custom tables are outside this proof.
 * A sentinel plus any valid fragment remains below the cutoff, whereas every
 * valid fragment is strictly above it. Retain the original H=0 empty-cell
 * semantics and all existing selection/traceback branches in both C paths.
 */
#define THAL_ENTROPY_ABS_BOUND (16.0 * (4190.0 + THAL_MAX_LOOP) * (2.0 * THAL_MAX_SEQ + 1.0))
#define THAL_ENTROPY_CUTOFF (-2.0 * THAL_ENTROPY_ABS_BOUND)
#define THAL_ENTROPY_UNREACHABLE (-4.0 * THAL_ENTROPY_ABS_BOUND)
#endif
