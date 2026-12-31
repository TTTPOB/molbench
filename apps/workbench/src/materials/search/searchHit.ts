import type { searchRecords } from '@molbench/core/materialSearch/search';
import type { LibraryFileResult } from '@molbench/protocol';
import type { Location } from '@molbench/protocol/schema';

export type LibraryFileIdentity = Pick<LibraryFileResult, 'rootId' | 'relPath'>;
export type LocalSearchHit = ReturnType<typeof searchRecords>['hits'][number];
type LibraryLocatedHit = { kind: 'library'; handle: FileSystemFileHandle; path: string; recordIndex: number | null; location?: Location };
export type SearchHit = LocalSearchHit | LibraryLocatedHit;
