import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
type SequencedState = Pick<SessionSnapshot, 'stateSeq'>;
// Correlate command receipts with fully applied SSE snapshots, not content revisions.
export function createStateReceipts<Snapshot extends SequencedState>({ read, apply, interrupted }: {
  read: (signal: AbortSignal) => Promise<Snapshot>;
  apply: (snapshot: Snapshot, signal: AbortSignal) => void | Promise<void>;
  interrupted: () => unknown;
}) {
  // Readiness carries the applied value instead of relying on a separate uninitialized snapshot.
  const createConnection = (): { controller: AbortController; opened: boolean; ready: Snapshot | null } => ({ controller: new AbortController(), opened: false, ready: null });
  let connection = createConnection(), sequence = -1;
  let delivery: Promise<unknown> = Promise.resolve();
  const waiters = new Set<() => void>();
  const active = (token: ReturnType<typeof createConnection>) => token === connection && !token.controller.signal.aborted;
  const notify = () => { for (const waiter of [...waiters]) waiter(); };
  const disconnect = (cause?: unknown) => connection.controller.abort(cause || interrupted());
  const enqueue = <Result>(token: ReturnType<typeof createConnection>, task: () => Promise<Result>) => {
    const next = delivery.then(task);
    // The caller still receives the error; cleanup lets a reconnect use the delivery lane.
    delivery = next.catch(cause => { if (active(token)) token.controller.abort(cause); });
    return next;
  };
  const adopt = async (token: ReturnType<typeof createConnection>, value: Snapshot) => {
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
    open() {
      if (connection.opened || connection.controller.signal.aborted) {
        disconnect(); connection = createConnection();
      }
      const token = connection; token.opened = true;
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
