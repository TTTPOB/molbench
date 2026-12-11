import { businessError, businessErrorData } from '@molbench/protocol/errors';
import type { Molecule, ProjectReference, ProjectReferenceKind, ReferenceHintQuery, ReferenceHints } from '@molbench/protocol/schema';
import { annotationOnlyChange } from './editAdapter.ts';
import { CoreError, sameContent } from './shared.ts';
import type { ValidatedProject } from './projectEnvelope.ts';
import { parseProjectArchive } from './projectArchive.ts';
import { referenceSnapshot, type ReferenceArchiveBytes, type ReferenceSnapshot } from './referenceSnapshot.ts';
import { MATERIAL_FINGERPRINT_VERSION } from './materialFingerprint.ts';
import { normalizeReferenceLocation, referencePositionKey, referenceLocator, referenceLocations, type ReferenceLocation, type ReferenceLocator } from './referencePath.ts';

export const MAX_REFERENCE_DEPTH = 8;
type ReferenceRead = { bytes: ReferenceArchiveBytes } | { status: 'missing' | 'inaccessible'; reason: string };
export type ReferenceReader = (location: ReferenceLocation) => ReferenceRead | Promise<ReferenceRead>;
export type ReferenceGraphInput = {
  project: ValidatedProject;
  holder?: ReferenceLocation;
  hints?: (query: ReferenceHintQuery) => ReferenceHints | undefined | Promise<ReferenceHints | undefined>;
  followDirect?: boolean;
  read: ReferenceReader;
  /** Optional viewport identity for two locators known to name the same file. */
  identify?: (location: ReferenceLocation) => string | undefined | Promise<string | undefined>;
};
export type ReferenceEdge = { sourceId: number; reference: ReferenceLocator & { kind: ProjectReferenceKind } & Partial<Pick<ProjectReference,
  'material_digest' | 'digest_version' | 'accepted_target_id'>> };
type Edge = ReferenceEdge & { molecule?: Molecule };

type ReferenceChain = 'verified' | 'changed' | 'incomplete' | 'invalid';
type ReferenceIssue = ReturnType<typeof businessErrorData> & { status: 'missing' | 'inaccessible' | 'invalid'; pathChain: ReferenceLocation[] };
export type ReferenceObservation = {
  sourceId: number;
  locator: ReferenceLocator;
  location?: ReferenceLocation;
  kind: ProjectReferenceKind;
  direct: 'matches' | 'changed' | null;
  changeReason?: 'target-replaced' | 'material-changed';
  materialLayer?: 'sequence' | 'attachments';
  chain: ReferenceChain;
  accepted: { targetId?: number; digest?: string; digestVersion?: number };
  relocationCandidates?: ReferenceLocation[];
  locationUpdated?: boolean;
  observed?: { targetId: number; digest: string; digestVersion: number };
  issue?: ReferenceIssue;
  chainIssue?: ReferenceIssue;
};

type Entry = { observation: ReferenceObservation; snapshot?: ReferenceSnapshot; longest: ReferenceLocation[]; reusable: boolean; identities: Set<string> };
const rank: Record<ReferenceChain, number> = { verified: 0, changed: 1, incomplete: 2, invalid: 3 };
export const projectReferenceEdges = (project: ValidatedProject) => project.strategy.sources.flatMap(source => source.project_reference
  ? [{ sourceId: source.id, reference: source.project_reference }] : []);
const referencesOf = (project: ValidatedProject): Edge[] => projectReferenceEdges(project).map(edge => ({ ...edge,
  molecule: project.strategy.sequences.find(record => record.id === edge.sourceId)?.molecular_content }));
export const isStructuralReferenceError = (code: string) => code === 'REFERENCE_CYCLE' || code === 'REFERENCE_DEPTH_LIMIT';
const knownFailure = (error: unknown): boolean => error instanceof CoreError
  || (error instanceof Error && 'code' in error && typeof error.code === 'string' && 'params' in error);
const issue = (status: ReferenceIssue['status'], pathChain: ReferenceLocation[], error: unknown): ReferenceIssue =>
  ({ ...businessErrorData(error), status, pathChain });
const prefixIssue = (holder: ReferenceLocation, problem: ReferenceIssue) => ({ ...problem, pathChain: [holder, ...problem.pathChain] });

/** Used after direct paths fail. Index entries are clues, not proof of file identity. */
export async function verifyReferenceRelocation<T extends { id: string; here: ReferenceLocation }>(
  original: ReferenceLocation, clue: ReferenceHints | undefined,
  verify: (location: ReferenceLocation, fromMove: boolean) => Promise<T | undefined>,
): Promise<T[]> {
  if (clue?.moved?.rootId === original.rootId) {
    const moved = await verify(normalizeReferenceLocation(clue.moved), true);
    if (moved) return [moved];
  }
  const verified = new Map<string, T>();
  for (const candidate of clue?.matching ?? []) {
    const match = await verify(normalizeReferenceLocation(candidate), false);
    // Multiple mounts may expose one physical file. Prefer its original root identity.
    if (match && (!verified.has(match.id) || match.here.rootId === original.rootId)) verified.set(match.id, match);
  }
  return [...verified.values()];
}

export function examineReferenceGraph({ project, ...reader }: ReferenceGraphInput, proposed?: Edge) {
  return walkReferenceGraph(reader, referencesOf(project), proposed, true);
}

export function visitReferenceFiles(reader: Omit<ReferenceGraphInput, 'project'>, edges: ReferenceEdge[], proposed?: ReferenceEdge) {
  return walkReferenceGraph(reader, edges, proposed, false);
}

async function walkReferenceGraph({ holder, read, identify, hints, followDirect = true }: Omit<ReferenceGraphInput, 'project'>, edges: Edge[], proposed: Edge | undefined, compare: boolean) {
  const root = holder && normalizeReferenceLocation(holder);
  const identities = new Map<string, string>();
  const identity = async (location: ReferenceLocation) => {
    const locator = referencePositionKey(location);
    const prior = identities.get(locator);
    if (prior !== undefined) return prior;
    const alias = await identify?.(location);
    const key = alias === undefined ? 'locator:' + locator : 'identity:' + alias;
    identities.set(locator, key);
    return key;
  };
  const archiveAt = async (location: ReferenceLocation) => {
    const result = await read(location);
    if ('status' in result) return { unreadable: true, problem: issue(result.status, [location], businessError(
      result.status === 'missing' ? 'REFERENCE_FILE_MISSING' : 'REFERENCE_FILE_INACCESSIBLE', { reason: result.reason })) } as const;
    try {
      return { archive: await parseProjectArchive(result.bytes, { lazy: true }), snapshots: new Map<ProjectReferenceKind, ReferenceSnapshot | ReferenceIssue>() } as const;
    } catch (error) {
      if (!knownFailure(error)) throw error;
      return { problem: issue('invalid', [location], error) } as const;
    }
  };
  // Read/decode independent of traversal depth. Only fully explored nodes turn black.
  const archives = new Map<string, Awaited<ReturnType<typeof archiveAt>>>();
  const active = new Set(root ? [await identity(root)] : []);
  const load = async (location: ReferenceLocation, key: string) => {
    let archive = archives.get(key);
    if (!archive) { archive = await archiveAt(location); archives.set(key, archive); }
    return archive;
  };
  const snapshotAt = async (location: ReferenceLocation, loaded: Awaited<ReturnType<typeof archiveAt>>, kind: ProjectReferenceKind) => {
    if (loaded.problem) return loaded.problem;
    let snapshot = loaded.snapshots.get(kind);
    if (!snapshot) {
      try { snapshot = await referenceSnapshot(loaded.archive, kind); }
      catch (error) {
        if (!knownFailure(error)) throw error;
        snapshot = issue(businessErrorData(error).code === 'REFERENCE_TARGET_MISSING' ? 'missing' : 'invalid', [location], error);
      }
      loaded.snapshots.set(kind, snapshot);
    }
    return snapshot;
  };
  const complete = new Map<string, { children: Entry[]; identities: Set<string> }>();
  const files = new Map<string, { location: ReferenceLocation; references: ReferenceObservation[] }>();
  const structural: ReferenceIssue[] = [];

  const inspect = async (from: ReferenceLocation | undefined, { sourceId, reference, molecule }: Edge, ancestry: ReferenceLocation[], depth: number): Promise<Entry> => {
    const { kind, material_digest: digest, digest_version: digestVersion, accepted_target_id: targetId } = reference;
    const locator = referenceLocator(reference);
    const observation: ReferenceObservation = { sourceId, kind, locator, direct: null, chain: 'verified', accepted: { targetId, digest, digestVersion } };
    const branchIdentities = new Set<string>();
    const stop = (problem: ReferenceIssue, longest: ReferenceLocation[] = [], reusable = true): Entry => {
      observation.issue = problem;
      observation.chain = problem.status === 'invalid' ? 'invalid' : 'incomplete';
      return { observation, longest, reusable, identities: branchIdentities };
    };
    let locations: ReferenceLocation[];
    try { locations = referenceLocations(from, locator); }
    catch (error) {
      if (!knownFailure(error)) throw error;
      const status = businessErrorData(error).code === 'REFERENCE_OUTSIDE_ROOT' ? 'inaccessible' : 'invalid';
      return stop(issue(status, from ? [from] : [], error));
    }
    let location = locations[0], key = await identity(location);
    let loaded;
    for (const candidate of locations) {
      location = candidate;
      key = await identity(location);
      if (active.has(key) || depth > MAX_REFERENCE_DEPTH) break;
      loaded = await load(location, key);
      if (!loaded.unreadable) break;
    }
    if (loaded?.unreadable && digest && digestVersion === MATERIAL_FINGERPRINT_VERSION && hints
      && !(proposed?.sourceId === sourceId && depth === 1)) {
      const original = locations[locations.length - 1];
      const clue = await hints({ rootId: original.rootId, path: original.path, kind, digest, digestVersion });
      const verified = await verifyReferenceRelocation(original, clue, async (here, fromMove) => {
        const id = await identity(here);
        if (!fromMove && active.has(id)) return;
        const file = await load(here, id);
        const snapshot = await snapshotAt(here, file, kind);
        if (!('status' in snapshot) && (fromMove || snapshot.digest === digest)) return { here, id, file };
      });
      if (verified.length) {
        observation.relocationCandidates = verified.map(result => result.here);
        const [only] = verified;
        if (verified.length === 1 && only.here.rootId === original.rootId && (depth > 1 || followDirect)) {
          location = only.here; key = only.id; loaded = only.file;
        }
      }
    }
    observation.location = location;
    branchIdentities.add(key);
    const rejectGraph = (code: string, params?: Record<string, unknown>) => {
      const failure = businessError(code, params);
      structural.push(issue('invalid', [...ancestry, location], failure));
      return stop(issue('invalid', [location], failure), [location], false);
    };
    if (active.has(key)) return rejectGraph('REFERENCE_CYCLE');
    if (depth > MAX_REFERENCE_DEPTH) return rejectGraph('REFERENCE_DEPTH_LIMIT', { limit: MAX_REFERENCE_DEPTH });

    loaded ??= await load(location, key);
    if (loaded.problem) return stop({ ...loaded.problem, pathChain: [location] }, [location]);
    const { archive } = loaded;
    // The same bytes reached through another authorized root may resolve its
    // relative paths differently. Identity merges reads and detects cycles;
    // rooted location is the memo key for outbound traversal.
    const locationKey = referencePositionKey(location);
    let cached = complete.get(locationKey);
    // A black subtree can still revisit a gray ancestor through an alias reached
    // under a different authorization root. Rewalk it with the current stack.
    if (!cached || (identify && [...active].some(id => cached?.identities.has(id)))) {
      active.add(key);
      const children = [];
      for (const edge of compare ? referencesOf(archive.project) : projectReferenceEdges(archive.project)) children.push(await inspect(location, edge, [...ancestry, location], depth + 1));
      active.delete(key);
      cached = { children, identities: new Set(children.flatMap(entry => [...entry.identities])) };
      if (children.every(entry => entry.reusable)) complete.set(locationKey, cached);
      files.set(locationKey, { location, references: children.map(entry => entry.observation) });
    }
    const { children } = cached;
    for (const descendant of cached.identities) branchIdentities.add(descendant);
    const tail = children.reduce<ReferenceLocation[]>((longest, entry) => entry.longest.length > longest.length ? entry.longest : longest, []);
    const longest = [location, ...tail];
    let reusable = children.every(entry => entry.reusable);
    if (depth - 1 + longest.length > MAX_REFERENCE_DEPTH && reusable) {
      const failure = businessError('REFERENCE_DEPTH_LIMIT', { limit: MAX_REFERENCE_DEPTH });
      observation.chain = 'invalid';
      observation.chainIssue = issue('invalid', longest.slice(0, MAX_REFERENCE_DEPTH + 2 - depth), failure);
      structural.push({ ...observation.chainIssue, pathChain: [...ancestry, ...observation.chainIssue.pathChain] });
      reusable = false;
    }
    for (const { observation: child } of children) {
      const directStatus = child.issue?.status === 'invalid' ? 'invalid' : child.issue ? 'incomplete' : child.direct === 'changed' ? 'changed' : 'verified';
      const useChain = rank[child.chain] >= rank[directStatus];
      const childStatus = useChain ? child.chain : directStatus;
      const childProblem = useChain ? child.chainIssue ?? child.issue : child.issue;
      if (rank[childStatus] > rank[observation.chain]
        || (childProblem && isStructuralReferenceError(childProblem.code) && !isStructuralReferenceError(observation.chainIssue?.code ?? ''))) {
        observation.chain = childStatus;
        if (childProblem) observation.chainIssue = prefixIssue(location, childProblem);
      }
    }
    if (!compare) return { observation, longest, reusable, identities: branchIdentities };
    if (digestVersion !== undefined && digestVersion !== MATERIAL_FINGERPRINT_VERSION) {
      observation.issue = issue('invalid', [location], businessError('REFERENCE_UNSUPPORTED_DIGEST_VERSION', { digestVersion }));
      return { observation, longest, reusable, identities: branchIdentities };
    }
    const snapshot = await snapshotAt(location, loaded, kind);
    if ('status' in snapshot) {
      observation.issue = { ...snapshot, pathChain: [location] };
      return { observation, longest, reusable, identities: branchIdentities };
    }
    observation.observed = { digest: snapshot.digest, digestVersion: snapshot.digestVersion, targetId: snapshot.targetId };
    if (digest !== undefined) {
      observation.changeReason = targetId !== undefined && targetId !== snapshot.targetId ? 'target-replaced'
        : digest !== snapshot.digest ? 'material-changed' : undefined;
      observation.direct = observation.changeReason ? 'changed' : 'matches';
      if (molecule && digest !== snapshot.digest) {
        const next = snapshot.record.molecular_content;
        observation.materialLayer = sameContent(molecule, next) || annotationOnlyChange(molecule, next) ? 'attachments' : 'sequence';
      }
    }
    return { observation, snapshot, longest, reusable, identities: branchIdentities };
  };
  edges = [...edges];
  if (proposed) {
    const index = edges.findIndex(edge => edge.sourceId === proposed.sourceId);
    if (index === -1) edges.push(proposed);
    else edges[index] = { ...edges[index], ...proposed };
  }
  const entries: Entry[] = [];
  for (const edge of edges) entries.push(await inspect(root, edge, root ? [root] : [], 1));
  const references = entries.map(({ observation }) => observation);
  const graphCheck = structural.length || references.some(ref => ref.issue?.status === 'invalid' || ref.chain === 'invalid') ? 'invalid'
    : references.some(ref => ref.issue || ref.chain === 'incomplete') ? 'incomplete' : 'verified';
  return { entries, references, files: [...files.values()], structural, graphCheck } as const;
}

/** Observations are transient. This never changes the project or its history. */
export async function inspectProjectReferences(input: ReferenceGraphInput) {
  const { references, files, structural, graphCheck } = await examineReferenceGraph(input);
  return { references, files, structural, graphCheck };
}

export function inaccessibleProjectReferences(project: ValidatedProject, reason: string): Awaited<ReturnType<typeof inspectProjectReferences>> {
  const references = projectReferenceEdges(project).map<ReferenceObservation>(({ sourceId, reference }) => ({
    sourceId, locator: referenceLocator(reference),
    kind: reference.kind, direct: null, chain: 'incomplete',
    accepted: { targetId: reference.accepted_target_id, digest: reference.material_digest, digestVersion: reference.digest_version },
    issue: issue('inaccessible', [], businessError('REFERENCE_FILE_INACCESSIBLE', { reason })),
  }));
  return { references, files: [], structural: [], graphCheck: 'incomplete' };
}
