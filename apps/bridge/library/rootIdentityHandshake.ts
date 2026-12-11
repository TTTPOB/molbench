import { newRootId, ROOT_ID_PATTERN, validateRootMarker } from '@molbench/protocol';
import type { RootIdentityRequest, RootIdentityReply, RootLocation } from '@molbench/protocol';
import { businessError } from '@molbench/protocol/errors';
import type { IdentityProbe, IdentityWrite } from './rootIdentities.ts';

type Probe = Extract<RootIdentityRequest, { action: 'probe' }>;
type Lease = { id: string; sessionId: string; released: Promise<void>; release: () => void; timer?: NodeJS.Timeout; write?: IdentityWrite };
const invalid = () => Object.assign(businessError('ROOT_MARKER_INVALID'), { status: 400 });
const string = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
function location(value: unknown): RootLocation {
  if (value && typeof value === 'object' && 'kind' in value && 'directory' in value && string(value.directory)) {
    if (value.kind === 'browser' && 'profile' in value && string(value.profile)) return { kind: 'browser', profile: value.profile, directory: value.directory };
    if (value.kind === 'cli' && 'environment' in value && string(value.environment) && 'path' in value && string(value.path)) {
      return { kind: 'cli', environment: value.environment, path: value.path, directory: value.directory };
    }
  }
  throw invalid();
}

/** Hold a root's turn across the viewport's read and optional write/read-back, not across human decisions. */
export function rootIdentityHandshake(probe: (sessionId: string, request: Probe) => Promise<IdentityProbe>, finish: (plan: IdentityWrite) => Promise<void>) {
  const leases = new Map<string, Lease>();
  let closed = false;
  function touch(lease: Lease) {
    lease.timer = setTimeout(lease.release, 10_000);
    lease.timer.unref();
  }
  return {
    async request(sessionId: string, rootId: string, body: Record<string, unknown>, signal: AbortSignal): Promise<RootIdentityReply> {
      if (!ROOT_ID_PATTERN.test(rootId)) throw invalid();
      if (body.action === 'start') {
        for (let prior = leases.get(rootId); prior; prior = leases.get(rootId)) await prior.released;
        if (closed || signal.aborted) throw Object.assign(businessError('LIBRARY_CLOSED'), { status: 503 });
        const { promise, resolve } = Promise.withResolvers<void>();
        const lease: Lease = { id: newRootId(), sessionId, released: promise, release: () => {
          clearTimeout(lease.timer);
          if (leases.get(rootId) === lease) leases.delete(rootId);
          resolve();
        } };
        leases.set(rootId, lease);
        touch(lease);
        return { status: 'started', lease: lease.id };
      }
      const lease = leases.get(rootId);
      if (!lease || lease.id !== body.lease || lease.sessionId !== sessionId || !lease.timer) {
        if (body.action === 'finish' && body.marker === undefined) return { status: 'released' };
        throw Object.assign(businessError('ROOT_IDENTITY_EXPIRED'), { status: 409 });
      }
      clearTimeout(lease.timer);
      lease.timer = undefined;
      let awaitingWrite = false;
      try {
        if (body.action === 'probe' && !lease.write) {
          const marker = validateRootMarker(body.marker);
          if (marker.rootId !== rootId || !string(body.label) || typeof body.writable !== 'boolean') throw invalid();
          const choice = body.choice;
          if (choice !== undefined && choice !== 'keep' && choice !== 'replace' && choice !== 'temporary') throw invalid();
          const result = await probe(sessionId, { action: 'probe', lease: lease.id, label: body.label, marker, location: location(body.location), writable: body.writable, choice });
          if (result.status !== 'write') return result;
          lease.write = result.plan;
          awaitingWrite = true;
          touch(lease);
          return { status: 'write', marker: result.plan.marker };
        }
        if (body.action === 'finish') {
          if (body.marker === undefined) return { status: 'released' };
          const marker = validateRootMarker(body.marker);
          if (!lease.write || marker.token !== lease.write.marker.token || marker.rootId !== lease.write.marker.rootId) throw invalid();
          await finish(lease.write);
          return { status: 'ready', marker };
        }
        throw invalid();
      } finally {
        if (!awaitingWrite) lease.release();
      }
    },
    close() { closed = true; for (const lease of leases.values()) lease.release(); },
  };
}
