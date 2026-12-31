import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
type SequencedState = Pick<SessionSnapshot, 'stateSeq'>;
// Correlate command receipts with fully applied SSE snapshots, not content revisions.
export function createStateReceipts<Snapshot extends SequencedState>({ read, apply, interrupted }: {
  read: (signal: AbortSignal) => Promise<Snapshot>;
  apply: (snapshot: Snapshot, signal: AbortSignal) => void | Promise<void>;
  interrupted: () => unknown;
}) {
  // Readiness carries the applied value instead of relying on a separate uninitialized snapshot.
  type Connection = { controller: AbortController; onFailure?: (cause: unknown) => void; ready: Snapshot | null };
  const createConnection = (): Connection => ({ controller: new AbortController(), ready: null });
  let connection = createConnection(), sequence = -1;
  let delivery: Promise<unknown> = Promise.resolve();
  const waiters = new Set<() => void>();
  const active = (token: Connection) => token === connection && !token.controller.signal.aborted;
  const notify = () => { for (const waiter of [...waiters]) waiter(); };
  const disconnect = (cause?: unknown) => connection.controller.abort(cause || interrupted());
  const enqueue = (token: Connection, task: () => Promise<boolean>) => {
    // Any failed adoption invalidates this stream, including a gap read or mirror refresh.
    const next = delivery.then(task).catch(cause => {
      if (active(token)) { token.controller.abort(cause); token.onFailure?.(cause); }
      return false;
    });
    delivery = next;
    return next;
  };
  const adopt = async (token: Connection, value: Snapshot) => {
    await apply(value, token.controller.signal);
    if (!active(token)) return false;
    sequence = value.stateSeq; token.ready = value; notify(); return true;
  };
  const wait = (target: number, token = connection): Promise<void> => {
    const signal = token.controller.signal;
    if (signal.aborted) return Promise.reject(signal.reason);
    if (token.ready && sequence >= target) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const finish = <Value>(callback: (value: Value) => void) => (value: Value) => { waiters.delete(receive); signal.removeEventListener('abort', abort); callback(value); };
      const abort = () => finish(reject)(signal.reason);
      const receive = () => { if (active(token) && token.ready && sequence >= target) finish(resolve)(); };
      waiters.add(receive); signal.addEventListener('abort', abort, { once: true });
    });
  };
  return {
    open(onFailure: (cause: unknown) => void) {
      if (connection.onFailure || connection.controller.signal.aborted) {
        disconnect(); connection = createConnection();
      }
      const token = connection; token.onFailure = onFailure;
      return enqueue(token, async () => {
        const value = await read(token.controller.signal);
        if (!active(token)) return false;
        sequence = -1;
        return adopt(token, value);
      });
    },
    receive(value: Snapshot) {
      const token = connection;
      return enqueue(token, async () => {
        if (!active(token)) return false;
        if (value.stateSeq <= sequence) return token.ready !== null;
        if (token.ready && value.stateSeq > sequence + 1) {
          const fresh = await read(token.controller.signal);
          if (!active(token)) return false;
          // A lower REST sequence belongs to a restarted session; wait for its SSE open.
          if (fresh.stateSeq < value.stateSeq) throw interrupted();
          return adopt(token, fresh);
        } else return adopt(token, value);
      });
    },
    // Finish an optimistic mirror through the same lane, without another GET or sequence.
    refresh() {
      const token = connection;
      return enqueue(token, async () => {
        const snapshot = token.ready;
        if (!active(token) || snapshot === null) return false;
        await apply(snapshot, token.controller.signal);
        return active(token);
      });
    },
    wait,
    async run<Receipt extends SequencedState>(task: (signal: AbortSignal) => Promise<Receipt>): Promise<Receipt> {
      const token = connection, signal = token.controller.signal;
      signal.throwIfAborted();
      let rejectDisconnection: (reason?: unknown) => void;
      const abort = () => rejectDisconnection(signal.reason);
      const disconnected = new Promise<never>((_resolve, reject) => {
        rejectDisconnection = reject;
        signal.addEventListener('abort', abort, { once: true });
      });
      try {
        return await Promise.race([disconnected, (async () => {
          await wait(0, token); signal.throwIfAborted();
          const receipt = await task(signal);
          await wait(receipt.stateSeq, token);
          return receipt;
        })()]);
      } finally { signal.removeEventListener('abort', abort); }
    },
    close: disconnect,
  };
}
