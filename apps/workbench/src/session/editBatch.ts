import { BRIDGE_HTTP_PATHS, bridgePath } from '@molbench/protocol';
import { getSessionId } from '../workspace/sessionContext.ts';
import type { Command } from '@molbench/protocol';
import type { EditBatch } from '@molbench/protocol/session';
import type { SessionEditReceipt, SessionReply } from '../../../bridge/snapshot.ts';
import { businessError, businessErrorData } from '@molbench/protocol/errors';

type DescriptionStep = Record<string, unknown> & { type: Extract<Command['operation'], 'setDescriptionDraft' | 'cancelDescriptionDraft'> };
type QueuedStep = EditBatch['steps'][number] | DescriptionStep;
type QueuedBatch = Pick<EditBatch, 'browserId' | 'batchId' | 'baseRevision' | 'roundTripMs'> & { steps: QueuedStep[] };
type ReceiptBasis = Pick<SessionReply<{ baseState: Pick<SessionEditReceipt['result']['baseState'], 'revision'> }>, 'result'>;
// The transport serves both edit batches and description commands; only batches carry steps/ID.
type RequestBody = Pick<QueuedBatch, 'browserId' | 'baseRevision' | 'roundTripMs'> & Partial<Pick<QueuedBatch, 'batchId' | 'steps'>> & Record<string, unknown>;

// Only a session reply can reject the branch. A dropped transport is not a rejection.
export const isSessionRejection = (cause: unknown) => cause !== null && typeof cause === 'object'
  && 'stateSeq' in cause && Number.isSafeInteger(cause.stateSeq) && 'code' in cause && !!cause.code
  && cause.code !== 'SESSION_INTERNAL_ERROR' && cause.code !== 'SESSION_PERSIST_FAILED' && cause.code !== 'VIEWPORT_TAKEN_OVER';

export function createEditBatch<Receipt extends ReceiptBasis>({ documentKey, browserId, request, revision, roundTrip = () => 0, onAccepted, onRejected, onPending, onError }: {
  documentKey: string; browserId: EditBatch['browserId'];
  request: (path: string, body: RequestBody) => Promise<Receipt>;
  revision: () => EditBatch['baseRevision']; roundTrip?: () => EditBatch['roundTripMs'];
  onAccepted: (receipt: Receipt) => unknown;
  onRejected: (steps: QueuedStep[], cause: unknown) => unknown;
  onPending: (pending: boolean) => unknown; onError: (cause: unknown) => unknown;
}) {
  let queued: { steps: QueuedStep[]; batch: QueuedBatch | null; revision: EditBatch['baseRevision'] } | null = null;
  let sending: Promise<Receipt | undefined> | null = null, paused = false, disposed = false;
  const publish = <Arguments extends unknown[]>(callback: (...args: Arguments) => unknown, ...args: Arguments) => { if (!disposed) return callback(...args); };
  const isDescription = (action: QueuedStep) => ['setDescriptionDraft', 'cancelDescriptionDraft'].includes(action.type);
  const count = () => queued ? queued.steps.length + (queued.batch?.steps.length || 0) : 0;
  const pending = () => count() > 0;
  const unconfirmed = (cause: unknown) => businessError('BROWSER_EDITS_UNCONFIRMED', { count: count() }, { cause: businessErrorData(cause, 'SESSION_REQUEST_FAILED') });
  const flush = (): Promise<Receipt | undefined> => {
    if (sending) return sending;
    if (!pending() || disposed) return Promise.resolve(undefined);
    const drain = async () => {
      let receipt: Receipt | undefined;
      for (let queue = queued; queue && pending() && !disposed; queue = queued) {
        if (!queue.batch) {
          const description = isDescription(queue.steps[0]);
          const boundary = queue.steps.findIndex(action => isDescription(action) !== description);
          queue.batch = { browserId, batchId: crypto.randomUUID(), baseRevision: queue.revision, roundTripMs: roundTrip(),
            steps: queue.steps.splice(0, boundary < 0 ? queue.steps.length : boundary) };
        }
        const batch = queue.batch;
        try {
          if (isDescription(batch.steps[0])) {
            // Consecutive assignments share the ordinary edit queue and submit only their final value.
            const { type: operation, ...fields } = batch.steps[batch.steps.length - 1];
            receipt = await request(BRIDGE_HTTP_PATHS.commands, { ...fields, operation, documentKey, browserId,
              baseRevision: batch.baseRevision, roundTripMs: batch.roundTripMs, viewport: 'browser', actor: 'human' });
          } else receipt = await request(bridgePath('documentEdits', { documentKey, sessionId: getSessionId() }), batch);
          await publish(onAccepted, receipt);
          queue.revision = receipt.result.baseState.revision;
          queue.batch = null; paused = false;
        } catch (cause) {
          if (isSessionRejection(cause)) {
            const rejected = [...batch.steps, ...queue.steps];
            // Clear before awaiting UI recovery: a disconnected recovery cannot lock add/flush.
            queued = null; paused = false;
            await publish(onRejected, rejected, cause);
            throw cause;
          }
          paused = true;
          throw unconfirmed(cause);
        }
      }
      if (!pending()) queued = null;
      return receipt;
    };
    sending = drain().finally(async () => {
      sending = null; await publish(onPending, pending());
      // An input may arrive while the previous drain's final notification is being applied.
      if (pending() && !paused && !disposed) await flush();
    });
    return sending;
  };
  return {
    pending, count,
    isPaused: () => paused,
    add(action: QueuedStep) {
      if (disposed) return;
      if (!queued) queued = { steps: [], batch: null, revision: revision() };
      queued.steps.push(structuredClone(action)); publish(onPending, true);
      if (!paused) flush().catch(cause => publish(onError, cause));
    },
    flush,
    // Unlike an offline flush, resume is called only after adopting a connected baseline.
    resume() { if (!pending()) paused = false; return flush(); },
    pause() { paused = true; },
    dispose() { disposed = true; },
  };
}
