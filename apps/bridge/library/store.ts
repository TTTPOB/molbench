import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LIBRARY_EXTRACTOR_VERSION } from '@molbench/core/library';
import type { LibraryExtract } from '@molbench/core/library';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { normalizeRelPath } from '@molbench/protocol';
import type { ManifestRequest, ManifestReply, RootCoverage, LibraryFileResult, LibraryRecordResult, LibraryHit } from '@molbench/protocol';
import type { Location, ReferenceHintQuery, ReferencePosition } from '@molbench/protocol/schema';

export const MAX_RECORD_LENGTH = 2_000_000;
const RETIRE_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_DATABASE_BYTES = 2 * 1024 ** 3;

type RootRow = { root_id: string; label: string; ephemeral: number; touched_at: number; last_complete_walk_at: number | null };
export type EntryRow = { id: number; root_id: string; rel_path: string; size: number; mtime_ms: number; extractor_version: number | null } & (
  | { status: 'indexed'; error_code: null; kind: 'molecule' | 'project'; indexed_at: number }
  | { status: 'failed'; error_code: string; kind: null; indexed_at: number }
  | { status: 'pending'; error_code: null; kind: null; indexed_at: null }
);
type RecordRow = { record_index: number; name: string; length: number; circular: number };
type TextRow = { entry_id: number; record_index: number | null; kind: LibraryHit['kind']; name: string; type: string; notes: string; location: string | null };
export type SequenceRow = { entry_id: number; record_index: number | null; name: string; length: number; circular: number; sequence: string; kind: 'sequence' | 'oligo' };

/** Only the library worker owns this synchronous database. */
export class LibraryStore {
  readonly db: DatabaseSync;
  readonly path: string;

  constructor(stateDir: string) {
    const directory = join(stateDir, 'index');
    mkdirSync(directory, { recursive: true });
    this.path = join(directory, 'library.sqlite');
    this.db = new DatabaseSync(this.path);
    // The old derived table could contain only one digest per file. The next scan reextracts it.
    const fingerprints = this.db.prepare('PRAGMA table_info(reference_fingerprint)').all();
    if (fingerprints.length && !fingerprints.some(column => column.name === 'is_reference')) {
      this.db.exec('DROP TABLE reference_fingerprint');
    }
    this.db.exec(`
      PRAGMA auto_vacuum=INCREMENTAL;
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS root (
        root_id TEXT PRIMARY KEY, label TEXT NOT NULL, ephemeral INTEGER NOT NULL,
        touched_at INTEGER NOT NULL, last_complete_walk_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS entry (
        id INTEGER PRIMARY KEY, root_id TEXT NOT NULL REFERENCES root(root_id) ON DELETE CASCADE,
        rel_path TEXT NOT NULL, size INTEGER NOT NULL, mtime_ms REAL NOT NULL,
        extractor_version INTEGER, status TEXT NOT NULL, error_code TEXT,
        kind TEXT, indexed_at INTEGER, UNIQUE(root_id, rel_path)
      );
      CREATE TABLE IF NOT EXISTS reference_fingerprint (
        entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
        digest TEXT NOT NULL, digest_version INTEGER NOT NULL, is_reference INTEGER NOT NULL,
        PRIMARY KEY(entry_id,digest_version,digest)
      );
      CREATE INDEX IF NOT EXISTS reference_fingerprint_digest ON reference_fingerprint(digest_version,digest);
      CREATE TABLE IF NOT EXISTS reference_move (
        id INTEGER PRIMARY KEY, root_id TEXT NOT NULL REFERENCES root(root_id) ON DELETE CASCADE,
        old_path TEXT NOT NULL, new_path TEXT NOT NULL, moved_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS reference_move_root ON reference_move(root_id,id);
      CREATE TABLE IF NOT EXISTS record (
        id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
        record_index INTEGER NOT NULL, name TEXT NOT NULL, length INTEGER NOT NULL,
        circular INTEGER NOT NULL, sequence TEXT NOT NULL, is_protein INTEGER NOT NULL,
        UNIQUE(entry_id, record_index)
      );
      CREATE TABLE IF NOT EXISTS oligo (
        id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
        name TEXT NOT NULL, sequence TEXT NOT NULL, revcomp TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS oligo_sequence ON oligo(sequence);
      CREATE INDEX IF NOT EXISTS oligo_revcomp ON oligo(revcomp);
      CREATE INDEX IF NOT EXISTS record_entry ON record(entry_id);
      CREATE TABLE IF NOT EXISTS ann (
        id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
        record_index INTEGER, kind TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
        notes TEXT NOT NULL, location TEXT, search_text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ann_entry ON ann(entry_id, record_index);
      CREATE VIRTUAL TABLE IF NOT EXISTS ann_fts USING fts5(search_text, content='ann', content_rowid='id', tokenize='trigram');
      CREATE TRIGGER IF NOT EXISTS ann_insert AFTER INSERT ON ann BEGIN
        INSERT INTO ann_fts(rowid, search_text) VALUES(new.id, new.search_text);
      END;
      CREATE TRIGGER IF NOT EXISTS ann_delete AFTER DELETE ON ann BEGIN
        INSERT INTO ann_fts(ann_fts, rowid, search_text) VALUES('delete', old.id, old.search_text);
      END;
    `);
  }

  transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  touch(rootIds: string[], now = Date.now()) {
    const update = this.db.prepare('UPDATE root SET touched_at=? WHERE root_id=?');
    for (const rootId of rootIds) update.run(now, rootId);
  }

  manifest(rootId: string, label: string, ephemeral: boolean, request: ManifestRequest): ManifestReply {
    const entries = request.entries.map(entry => ({ ...entry, relPath: normalizeRelPath(entry.relPath) }));
    const removed = (request.removed ?? []).map(normalizeRelPath);
    const now = Date.now();
    const needed = this.transaction(() => {
      this.db.prepare(`
        INSERT INTO root(root_id,label,ephemeral,touched_at,last_complete_walk_at) VALUES(?,?,?,?,?)
        ON CONFLICT(root_id) DO UPDATE SET label=excluded.label, ephemeral=excluded.ephemeral,
        touched_at=excluded.touched_at, last_complete_walk_at=coalesce(excluded.last_complete_walk_at,root.last_complete_walk_at)
      `).run(rootId, label, Number(ephemeral), now, request.mode === 'full' ? now : null);
      const listed = new Set(entries.map(entry => entry.relPath));
      const previous = this.db.prepare('SELECT * FROM entry WHERE root_id=?').all(rootId) as EntryRow[];
      const byPath = new Map(previous.map(entry => [entry.rel_path, entry]));
      const deleteEntry = this.db.prepare('DELETE FROM entry WHERE root_id=? AND rel_path=?');
      if (request.mode === 'full') {
        for (const entry of previous) if (!listed.has(entry.rel_path)) deleteEntry.run(rootId, entry.rel_path);
      } else {
        for (const path of removed) deleteEntry.run(rootId, path);
      }
      const insert = this.db.prepare(`
        INSERT INTO entry(root_id,rel_path,size,mtime_ms,status) VALUES(?,?,?,?,'pending')
        ON CONFLICT(root_id,rel_path) DO UPDATE SET size=excluded.size, mtime_ms=excluded.mtime_ms,
        status='pending', extractor_version=NULL, error_code=NULL, kind=NULL, indexed_at=NULL
      `);
      const needed: string[] = [];
      for (const entry of entries) {
        const old = byPath.get(entry.relPath);
        if (old && old.size === entry.size && Math.floor(old.mtime_ms / 1000) === Math.floor(entry.mtimeMs / 1000)
          && old.extractor_version === LIBRARY_EXTRACTOR_VERSION && old.status !== 'pending') continue;
        if (old) this.clearContents(old.id);
        insert.run(rootId, entry.relPath, entry.size, entry.mtimeMs);
        needed.push(entry.relPath);
      }
      return needed;
    });
    return { needed, coverage: this.coverage([rootId])[0] };
  }

  requireReextraction(rootId: string) {
    this.db.prepare('UPDATE entry SET extractor_version=NULL WHERE root_id=?').run(rootId);
    // A copied root can inherit this ID. A move from the previous location cannot prove where its copy went.
    this.db.prepare('DELETE FROM reference_move WHERE root_id=?').run(rootId);  }

  recordMove(rootId: string, label: string, oldPath: string, newPath: string) {
    const now = Date.now();
    this.transaction(() => {
      this.db.prepare('INSERT INTO root(root_id,label,ephemeral,touched_at) VALUES(?,?,0,?) ON CONFLICT(root_id) DO NOTHING').run(rootId, label, now);
      this.db.prepare('INSERT INTO reference_move(root_id,old_path,new_path,moved_at) VALUES(?,?,?,?)').run(rootId, oldPath, newPath, now);
      this.touch([rootId], now);
    });
  }

  movedReference({ rootId, path }: ReferenceHintQuery): ReferencePosition | undefined {
    type Move = { id: number; old_path: string; new_path: string };
    const pathMatch = 'old_path=? OR substr(?,1,length(old_path)+1)=old_path||\'/\'';
    const first = this.db.prepare('SELECT id,old_path,new_path FROM reference_move WHERE root_id=? AND (' + pathMatch + ') ORDER BY id DESC LIMIT 1');
    const next = this.db.prepare('SELECT id,old_path,new_path FROM reference_move WHERE root_id=? AND id>? AND (' + pathMatch + ') ORDER BY id LIMIT 1');
    let move = first.get(rootId, path, path) as Move | undefined;
    if (!move) return;
    const original = path;
    while (move) {
      path = move.new_path + path.slice(move.old_path.length);
      move = next.get(rootId, move.id, path, path) as Move | undefined;
    }
    if (path !== original) return { rootId, path };
  }

  matchingReferences(rootIds: string[], { kind, digest, digestVersion }: ReferenceHintQuery): ReferencePosition[] {
    if (!rootIds.length) return [];
    const referenceOnly = kind ? 'AND is_reference=1 AND entry.kind=? ' : '';
    const kindArgs = kind ? [kind === 'MOLECULE_ROOT' ? 'molecule' : 'project'] : [];
    return this.db.prepare('SELECT entry.root_id AS rootId, entry.rel_path AS path FROM reference_fingerprint '
      + 'JOIN entry ON entry.id=reference_fingerprint.entry_id WHERE digest_version=? AND digest=? '
      + referenceOnly + 'AND entry.extractor_version=? AND entry.root_id IN (' + rootIds.map(() => '?').join(',') + ') ORDER BY entry.root_id,entry.rel_path')
      .all(digestVersion, digest, ...kindArgs, LIBRARY_EXTRACTOR_VERSION, ...rootIds) as ReferencePosition[];
  }

  private clearContents(entryId: number) {
    this.db.prepare('DELETE FROM reference_fingerprint WHERE entry_id=?').run(entryId);
    this.db.prepare('DELETE FROM ann WHERE entry_id=?').run(entryId);
    this.db.prepare('DELETE FROM record WHERE entry_id=?').run(entryId);
    this.db.prepare('DELETE FROM oligo WHERE entry_id=?').run(entryId);
  }

  write(rootId: string, relPath: string, size: number, mtimeMs: number, extracted: LibraryExtract | { errorCode: import('@molbench/protocol/errors').ErrorCode }) {
    relPath = normalizeRelPath(relPath);
    this.transaction(() => {
      const failed = 'errorCode' in extracted;
      const now = Date.now();
      // Save write-through may arrive before the first directory walk.
      this.db.prepare('INSERT INTO root(root_id,label,ephemeral,touched_at) VALUES(?,?,0,?) ON CONFLICT(root_id) DO NOTHING').run(rootId, rootId, now);
      const entry = this.db.prepare(`
        INSERT INTO entry(root_id,rel_path,size,mtime_ms,extractor_version,status,error_code,kind,indexed_at) VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(root_id,rel_path) DO UPDATE SET size=excluded.size, mtime_ms=excluded.mtime_ms,
        extractor_version=excluded.extractor_version, status=excluded.status, error_code=excluded.error_code,
        kind=excluded.kind, indexed_at=excluded.indexed_at RETURNING id
      `).get(rootId, relPath, size, mtimeMs, LIBRARY_EXTRACTOR_VERSION, failed ? 'failed' : 'indexed', failed ? extracted.errorCode : null, failed ? null : extracted.kind, now) as { id: number };
      this.clearContents(entry.id);
      this.touch([rootId], now);
      if (failed) return;
      const addFingerprint = this.db.prepare('INSERT INTO reference_fingerprint(entry_id,digest,digest_version,is_reference) VALUES(?,?,?,?)');
      for (const { digest, reference } of extracted.fingerprints) addFingerprint.run(entry.id, digest, extracted.digestVersion, Number(reference));
      const addText = this.db.prepare('INSERT INTO ann(entry_id,record_index,kind,name,type,notes,location,search_text) VALUES(?,?,?,?,?,?,?,?)');
      const text = (recordIndex: number | null, kind: LibraryHit['kind'], name: string, type = '', notes = '', location?: Location) => {
        addText.run(entry.id, recordIndex, kind, name, type, notes, location ? JSON.stringify(location) : null, [name, type, notes].join('\n').toLocaleLowerCase());
      };
      text(null, 'name', relPath);
      if (extracted.description) text(null, 'description', '', '', extracted.description);
      const addRecord = this.db.prepare('INSERT INTO record(entry_id,record_index,name,length,circular,sequence,is_protein) VALUES(?,?,?,?,?,?,?)');
      for (const record of extracted.records) {
        addRecord.run(entry.id, record.recordIndex, record.name, record.length, Number(record.circular), record.sequence, Number(record.isProtein));
        text(record.recordIndex, 'name', record.name);
        for (const ann of record.annotations) text(record.recordIndex, ann.kind, ann.name, ann.type, ann.notes, ann.location);
      }
      const addOligo = this.db.prepare('INSERT INTO oligo(entry_id,name,sequence,revcomp) VALUES(?,?,?,?)');
      for (const oligo of extracted.oligos) {
        const sequence = oligo.sequence.replace(/\s/g, '').toUpperCase();
        addOligo.run(entry.id, oligo.name, sequence, getReverseComplementSequenceString(sequence).toUpperCase());
        text(null, 'oligo', oligo.name);
      }
    });
  }

  coverage(rootIds: string[], folder?: string): RootCoverage[] {
    const prefix = folder ? folder + '/' : '';
    return rootIds.map(rootId => {
      const root = this.db.prepare('SELECT * FROM root WHERE root_id=?').get(rootId) as RootRow | undefined;
      if (!root) return { rootId, label: rootId, ephemeral: false, status: 'absent', total: 0, indexed: 0, failed: [], lastCompleteWalkAt: null, skippedLong: [] };
      const entries = this.db.prepare('SELECT * FROM entry WHERE root_id=? AND instr(rel_path,?)=1 ORDER BY rel_path').all(rootId, prefix) as EntryRow[];
      const skippedLong = this.db.prepare(`
        SELECT e.rel_path AS relPath,r.record_index AS recordIndex,r.name,r.length FROM record r
        JOIN entry e ON e.id=r.entry_id WHERE e.root_id=? AND instr(e.rel_path,?)=1 AND r.is_protein=0 AND r.length>? ORDER BY e.rel_path,r.record_index
      `).all(rootId, prefix, MAX_RECORD_LENGTH) as RootCoverage['skippedLong'];
      return { rootId, label: root.label, ephemeral: !!root.ephemeral, status: root.last_complete_walk_at === null ? 'absent' : entries.some(entry => entry.status === 'pending') ? 'indexing' : 'ready',
        total: entries.length, indexed: entries.filter(entry => entry.status === 'indexed').length,
        failed: entries.filter(entry => entry.status === 'failed').map(entry => ({ relPath: entry.rel_path, code: entry.error_code })),
        lastCompleteWalkAt: root.last_complete_walk_at === null ? null : new Date(root.last_complete_walk_at).toISOString(), skippedLong };
    });
  }

  textRows(rootId: string, query: string, folder?: string): TextRow[] {
    const lower = query.toLocaleLowerCase();
    const like = '%' + lower.replace(/[\\%_]/g, value => '\\' + value) + '%';
    // Quote FTS syntax: the user query is always a literal substring, not an FTS expression.
    const condition = [...lower].length < 3
      ? "a.search_text LIKE ? ESCAPE '\\'"
      : "a.id IN (SELECT rowid FROM ann_fts WHERE ann_fts MATCH ?) AND a.search_text LIKE ? ESCAPE '\\'";
    const params = [...lower].length < 3 ? [rootId, like] : [rootId, '"' + lower.replace(/"/g, '""') + '"', like];
    return this.db.prepare(`
      SELECT a.entry_id,a.record_index,a.kind,a.name,a.type,a.notes,a.location FROM ann a
      JOIN entry e ON e.id=a.entry_id WHERE e.root_id=? AND e.status='indexed' AND ${condition} AND instr(e.rel_path,?)=1
      ORDER BY e.rel_path,a.record_index,a.id
    `).all(...params, folder ? folder + '/' : '') as TextRow[];
  }

  sequenceBytes(rootId: string): number {
    const row = this.db.prepare(`
      SELECT coalesce(sum(bytes),0) AS bytes FROM (
        SELECT length(r.sequence)*2+256 AS bytes FROM record r JOIN entry e ON e.id=r.entry_id
          WHERE e.root_id=? AND r.is_protein=0 AND r.length<=?
        UNION ALL SELECT length(o.sequence)*2+256 FROM oligo o JOIN entry e ON e.id=o.entry_id WHERE e.root_id=?
      )
    `).get(rootId, MAX_RECORD_LENGTH, rootId) as { bytes: number };
    return row.bytes;
  }

  *sequences(rootId: string, folder?: string): Generator<SequenceRow> {
    const prefix = folder ? folder + '/' : '';
    const rows = this.db.prepare(`
      SELECT r.entry_id,r.record_index,r.name,r.length,r.circular,r.sequence,'sequence' AS kind
      FROM record r JOIN entry e ON e.id=r.entry_id WHERE e.root_id=? AND r.is_protein=0 AND r.length<=? AND instr(e.rel_path,?)=1
      UNION ALL SELECT o.entry_id,NULL,o.name,length(o.sequence),0,o.sequence,'oligo' FROM oligo o JOIN entry e ON e.id=o.entry_id WHERE e.root_id=? AND instr(e.rel_path,?)=1
    `).iterate(rootId, MAX_RECORD_LENGTH, prefix, rootId, prefix);
    for (const row of rows) yield row as SequenceRow;
  }

  fileResult(entryId: number): LibraryFileResult {
    const row = this.db.prepare("SELECT * FROM entry WHERE id=? AND status='indexed'").get(entryId) as Extract<EntryRow, { status: 'indexed' }>;
    return { rootId: row.root_id, relPath: row.rel_path, kind: row.kind, size: row.size, mtimeMs: row.mtime_ms,
      indexedAt: new Date(row.indexed_at).toISOString(), hitCount: 0, records: [] };
  }

  recordResult(entryId: number, recordIndex: number | null, includeMap: boolean): LibraryRecordResult {
    const row = recordIndex === null ? undefined : this.db.prepare('SELECT record_index,name,length,circular FROM record WHERE entry_id=? AND record_index=?').get(entryId, recordIndex) as RecordRow | undefined;
    const result: LibraryRecordResult = { recordIndex, name: row?.name ?? '', length: row?.length ?? 0, circular: !!row?.circular, hitCount: 0, hits: [] };
    if (includeMap && recordIndex !== null) {
      const annotations = this.db.prepare('SELECT name,type,location FROM ann WHERE entry_id=? AND record_index=? AND location IS NOT NULL ORDER BY id').all(entryId, recordIndex) as { name: string; type: string; location: string }[];
      result.map = { features: annotations.map(ann => ({ name: ann.name, type: ann.type, location: JSON.parse(ann.location) as Location })) };
    }
    return result;
  }

  retire(now = Date.now()): string[] {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const roots = this.db.prepare('SELECT * FROM root ORDER BY touched_at,root_id').all() as RootRow[];
    const removed: string[] = [];
    for (const root of roots) {
      if (now - root.touched_at <= RETIRE_AFTER_MS && statSync(this.path).size <= MAX_DATABASE_BYTES) break;
      this.transaction(() => this.db.prepare('DELETE FROM root WHERE root_id=?').run(root.root_id));
      removed.push(root.root_id);
      this.db.exec('PRAGMA incremental_vacuum; PRAGMA wal_checkpoint(TRUNCATE)');
    }
    return removed;
  }

  close() { this.db.close(); }
}
