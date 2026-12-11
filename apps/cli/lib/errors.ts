// Stable process exit codes are shared by all argv frontends.
export const EXIT = Object.freeze({ ok: 0, usage: 1, command: 2, unreachable: 3 });
export type ExitCode = typeof EXIT[keyof typeof EXIT];
export type FailureReceipt = { ok: false; code: string; params: Record<string, unknown>; details: unknown; status: number | null };
type ErrorOptions = { status?: number | null; params?: Record<string, unknown>; details?: unknown; exitCode?: ExitCode };

/** A structured failure. Human diagnostics belong to the formatting layer. */
export class CliError extends Error {
  code: string;
  status: number | null;
  params: Record<string, unknown>;
  details: unknown;
  exitCode: ExitCode;
  constructor(code: string, { status = null, params = {}, details = null, exitCode = EXIT.usage }: ErrorOptions = {}) {
    super(code);
    this.name = 'CliError';
    this.code = code;
    this.status = status;
    this.params = params;
    this.details = details;
    this.exitCode = exitCode;
  }
}

/** Preserve protocol diagnostics without copying exception prose into receipts. */
export function commandFailure(cause: unknown): CliError {
  if (cause instanceof CliError) return cause;
  const error = cause !== null && typeof cause === 'object' ? cause : {};
  return new CliError('code' in error && typeof error.code === 'string' ? error.code : 'CLI_INTERNAL_ERROR', {
    params: 'params' in error && error.params !== null && typeof error.params === 'object' && !Array.isArray(error.params) ? error.params as Record<string, unknown> : {},
    details: 'details' in error ? error.details : null,
    status: 'status' in error && typeof error.status === 'number' ? error.status : null,
    exitCode: EXIT.command,
  });
}

export function failureReceipt(cause: unknown): FailureReceipt {
  const { code, params, details, status } = commandFailure(cause);
  return { ok: false, code, params, details, status };
}
