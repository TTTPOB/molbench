// Mapped physical primer bases occupy template rows, including unpaired fray.
// Template-only context and unpositioned insertions do not extend that window.
import type { DuplexColumn } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';

/** Validated duplex columns retain physical primer order independently of template strand. */
export function primerSequenceFromColumns(columns: readonly DuplexColumn[], physicalSequence?: string | null): string {
  const sequence = columns.filter((column): column is DuplexColumn & { primer_index: number } => column.primer_index != null)
    .sort((a, b) => a.primer_index - b.primer_index).map(column => column.primer_base ?? '').join('');
  if (physicalSequence == null) return sequence;
  if (physicalSequence.toUpperCase() !== sequence.toUpperCase()) throw businessError('INVALID_PRIMER_BINDINGS');
  return physicalSequence;
}

export function isMappedPrimerColumn(column: DuplexColumn): column is DuplexColumn & { primer_index: number; template_position: number } {
  return column.primer_index != null && column.template_position != null;
}
