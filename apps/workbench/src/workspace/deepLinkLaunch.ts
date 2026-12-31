import { parseWorkspaceLink } from '@molbench/protocol';
import { DEEP_LINK_PATH, encodeDeepLink, parseDeepLink, type DeepLink } from '@molbench/protocol/deepLinks';

type Receive = (link: DeepLink) => void;
type LaunchQueue = { setConsumer: (consume: (params: { targetURL?: string }) => void) => void };

export function readLink(hash: string) {
  try { return parseDeepLink(hash); }
  catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ROOT_PATH_INVALID') return null;
    throw cause;
  }
}

export function consumeLaunches(initial: URL, deliver: (url: URL) => void) {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  // A cold launch also supplies the document URL as the first queued launch.
  let first = true;
  queue?.setConsumer(({ targetURL }) => {
    const duplicate = first && targetURL === initial.href;
    first = false;
    if (duplicate || !targetURL || !URL.canParse(targetURL)) return;
    const url = new URL(targetURL);
    if (url.origin === location.origin && (url.pathname === DEEP_LINK_PATH || parseWorkspaceLink(url.href))) deliver(url);
  });
  return () => queue?.setConsumer(() => {});
}

const channelName = (sessionId: string) => 'molbench.deep-link.' + sessionId;

export function createLinkInbox(sessionId: string) {
  const pending: DeepLink[] = [];
  let receive: Receive | undefined;
  let started = false;
  return {
    deliver(link: DeepLink) {
      if (receive) receive(link);
      else if (!started) pending.push(link);
      else return false;
      return true;
    },
    subscribe(listener: Receive) {
      started = true;
      receive = listener;
      pending.splice(0).forEach(listener);
      const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName(sessionId));
      if (channel) channel.onmessage = ({ data }) => {
        if (typeof data?.hash !== 'string' || typeof data.id !== 'string') return;
        const link = readLink(data.hash);
        if (!link) return;
        listener(link);
        channel.postMessage({ received: data.id });
        window.focus();
      };
      return () => { receive = undefined; channel?.close(); };
    },
  };
}

export async function forwardLink(sessionId: string, link: DeepLink, signal: AbortSignal) {
  if (typeof BroadcastChannel === 'undefined') return false;
  const channel = new BroadcastChannel(channelName(sessionId));
  const id = crypto.randomUUID();
  return new Promise<boolean>(resolve => {
    const finish = (accepted: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      channel.close();
      resolve(accepted);
    };
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 500);
    signal.addEventListener('abort', cancel);
    channel.onmessage = ({ data }) => { if (data?.received === id) finish(true); };
    channel.postMessage({ id, hash: new URL(encodeDeepLink(link, location.origin)).hash });
  });
}
