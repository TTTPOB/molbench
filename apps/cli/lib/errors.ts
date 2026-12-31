import { decodeBusinessError, type BusinessErrorData, type ErrorCode, type ErrorParams, type SimpleErrorCode } from '@molbench/protocol/errors';
// Stable process exit codes are shared by all argv frontends.
export const EXIT = Object.freeze({ ok: 0, usage: 1, command: 2, unreachable: 3 });
export type ExitCode = typeof EXIT[keyof typeof EXIT];
export type FailureReceipt = { [C in ErrorCode]: Pick<BusinessErrorData<C>, 'code' | 'params'> &
  { ok: false; details: unknown; status: number | null } }[ErrorCode];
type ErrorOptions<C extends ErrorCode> = { status?: number | null; details?: unknown; exitCode?: ExitCode } &
  ([C] extends [SimpleErrorCode] ? { params?: ErrorParams<C> } : { params: ErrorParams<C> });

export function systemCode(cause: unknown) {
  return cause instanceof Error && 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
}

/** CLI adds exit and transport metadata, not a second set of business codes. */
export class CliError<C extends ErrorCode = ErrorCode> extends Error {
  code: C;
  status: number | null;
  params: ErrorParams<C>;
  details: unknown;
  exitCode: ExitCode;
  constructor(code: C, ...args: [C] extends [SimpleErrorCode] ? [options?: ErrorOptions<NoInfer<C>>] : [options: ErrorOptions<NoInfer<C>>]) {
    super(code);
    this.name = 'CliError';
    this.code = code;
    const options = args[0];
    this.status = options?.status ?? null;
    this.params = (options?.params ?? {}) as ErrorParams<C>;
    this.details = options?.details ?? null;
    this.exitCode = options?.exitCode ?? EXIT.usage;
  }
}

/** Preserve protocol diagnostics without copying exception prose into receipts. */
export function commandFailure(cause: unknown): CliError {
  if (cause instanceof CliError) return cause;
  const failure = decodeBusinessError(cause);
  if (!failure) return new CliError('CLI_INTERNAL_ERROR', { exitCode: EXIT.command });
  const status = cause && typeof cause === 'object' && 'status' in cause && typeof cause.status === 'number' ? cause.status : null;
  return new CliError(failure.code, { params: failure.params, details: failure.details, status, exitCode: EXIT.command });
}

export function failureReceipt(cause: unknown): FailureReceipt {
  const { code, params, details, status } = commandFailure(cause);
  return { ok: false, code, params, details, status } as FailureReceipt;
}
