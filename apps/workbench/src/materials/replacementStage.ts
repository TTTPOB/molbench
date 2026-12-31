import type { moleculeRecord } from '@molbench/utils/sequenceRecord';
import type { metadataLossNotices } from '@molbench/utils/metadataLosses';
import type { readMaterialFile } from '../files/readMaterialFile.ts';

type FileRead = Awaited<ReturnType<typeof readMaterialFile>>;
export type StagedPair = { source: FileRead['sources'][number]; sequence: ReturnType<typeof moleculeRecord<FileRead['sequences'][number]>> };
export type StageMetadata = { warnings: ReturnType<typeof metadataLossNotices>; fileName: File['name']; recordIndex: number; recordCount: number; warning?: FileRead['warning'] };
export type WorkbenchReplacements = Record<string, StageMetadata & { pair: StagedPair }>;
