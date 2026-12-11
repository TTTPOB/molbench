import { newRootMarker } from '@molbench/protocol';
import type { RootIdentityReply, RootIdentityRequest, RootLocation, RootMarker } from '@molbench/protocol';
import type { LibraryStore } from './store.ts';

type Position = { key: string; scope: string; directory: string; label: string };
type Registered = Position & { first_seen: number; state: 'active' | 'deferred' | 'split' };
type Current = { token: string; position: string };
type Probe = Extract<RootIdentityRequest, { action: 'probe' }>;
export type IdentityWrite = { marker: RootMarker; before: RootMarker; position: Position; split: boolean };
export type IdentityProbe = Extract<RootIdentityReply, { status: 'ready' | 'conflict' }> | { status: 'write'; plan: IdentityWrite };

function position(sessionId: string, location: RootLocation, label: string): Position {
  return location.kind === 'browser'
    ? { key: JSON.stringify([sessionId, location.profile, location.directory]), scope: 'browser:' + location.profile, directory: location.directory, label }
    : { key: JSON.stringify([location.environment, location.path]), scope: 'cli:' + location.environment, directory: location.directory, label };
}
const sameDirectory = (a: Position, b: Position) => a.scope === b.scope && a.directory === b.directory;

/** These tables intentionally have no foreign key to the disposable index root table. */
export class RootIdentities {
  private readonly store: LibraryStore;
  constructor(store: LibraryStore) {
    this.store = store;
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS root_identity (
        root_id TEXT PRIMARY KEY, token TEXT NOT NULL, position TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS root_token (
        root_id TEXT NOT NULL, token TEXT NOT NULL, PRIMARY KEY(root_id, token)
      );
      CREATE TABLE IF NOT EXISTS root_position (
        root_id TEXT NOT NULL, key TEXT NOT NULL, scope TEXT NOT NULL, directory TEXT NOT NULL,
        label TEXT NOT NULL, first_seen INTEGER NOT NULL, state TEXT NOT NULL,
        PRIMARY KEY(root_id, key)
      );
    `);
  }
  probe(sessionId: string, request: Probe): IdentityProbe {
    const { marker, writable, choice, label, location } = request;
    const db = this.store.db, { rootId, token } = marker;
    const here = position(sessionId, location, label);
    const current = db.prepare('SELECT token,position FROM root_identity WHERE root_id=?').get(rootId) as Current | undefined;
    const positions = db.prepare("SELECT * FROM root_position WHERE root_id=? AND state<>'split' ORDER BY first_seen,key").all(rootId) as Registered[];
    const local = positions.filter(value => sameDirectory(value, here));
    const registered = local.find(value => value.key === here.key);
    const owner = positions.find(value => value.key === current?.position);
    const deferred = owner && !sameDirectory(here, owner) && local.some(value => value.state === 'deferred');
    const known = current && db.prepare('SELECT 1 FROM root_token WHERE root_id=? AND token=?').get(rootId, token);
    const stale = known && owner && token !== current?.token && !sameDirectory(here, owner);
    // Another runtime may have rotated the marker since this browser or CLI last saw the folder.
    const direct = owner?.scope === here.scope && !sameDirectory(here, owner) ? owner
      : !local.length ? positions.find(value => value.state === 'active' && value.scope === here.scope) : undefined;
    const other = deferred || stale ? owner : known ? direct : undefined;
    if (other) {
      if (writable && choice === 'replace') return { status: 'write', plan: { marker: newRootMarker(), before: marker, position: here, split: true } };
      if (writable && choice === 'keep') {
        this.store.transaction(() => {
          db.prepare("UPDATE root_position SET state='deferred' WHERE root_id=? AND scope=? AND directory=?").run(rootId, other.scope, other.directory);
          db.prepare("UPDATE root_position SET state='active' WHERE root_id=? AND scope=? AND directory=? AND state='deferred'").run(rootId, here.scope, here.directory);
          this.register(marker, here);
          this.store.requireReextraction(rootId);
        });
        return { status: 'ready', marker };
      }
      const firstHere = local[0]?.first_seen;
      const firstOther = positions.find(value => sameDirectory(value, other)) ?? other;
      const suggestion = deferred || firstHere === undefined && other.scope === here.scope ? 'replace'
        : firstHere === undefined || firstHere === firstOther.first_seen ? undefined : firstHere > firstOther.first_seen ? 'replace' : 'keep';
      return { status: 'conflict', conflict: { other: { label: firstOther.label, firstSeenAt: new Date(firstOther.first_seen).toISOString() }, suggestion } };
    }
    if (!writable) return { status: 'ready', marker };
    if (!known || token !== current?.token) {
      // A read-back can reach disk even when its acknowledgment never reaches the bridge.
      this.store.transaction(() => this.register(marker, here));
      return { status: 'ready', marker };
    }
    if (registered) {
      db.prepare('UPDATE root_position SET label=? WHERE root_id=? AND key=? AND label<>?').run(label, rootId, here.key, label);
      return { status: 'ready', marker };
    }
    return { status: 'write', plan: { marker: newRootMarker(rootId), before: marker, position: here, split: false } };
  }
  finish(plan: IdentityWrite) {
    const { before, marker, position: here, split } = plan;
    this.store.transaction(() => {
      if (split) {
        this.store.db.prepare("UPDATE root_position SET state='split' WHERE root_id=? AND scope=? AND directory=?").run(before.rootId, here.scope, here.directory);
        this.store.requireReextraction(before.rootId);
      }
      this.register(marker, here);
    });
  }
  private register(marker: RootMarker, here: Position) {
    const { db } = this.store;
    db.prepare('INSERT OR IGNORE INTO root_token(root_id,token) VALUES(?,?)').run(marker.rootId, marker.token);
    db.prepare(`INSERT INTO root_position(root_id,key,scope,directory,label,first_seen,state) VALUES(?,?,?,?,?,?,'active')
      ON CONFLICT(root_id,key) DO UPDATE SET first_seen=CASE WHEN directory=excluded.directory THEN first_seen ELSE excluded.first_seen END,
      scope=excluded.scope,directory=excluded.directory,label=excluded.label,state='active'`)
      .run(marker.rootId, here.key, here.scope, here.directory, here.label, Date.now());
    db.prepare(`INSERT INTO root_identity(root_id,token,position) VALUES(?,?,?)
      ON CONFLICT(root_id) DO UPDATE SET token=excluded.token, position=excluded.position`).run(marker.rootId, marker.token, here.key);
  }
}
