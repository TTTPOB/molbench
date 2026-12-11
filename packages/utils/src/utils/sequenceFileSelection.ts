import { businessError } from '@molbench/protocol/errors';

export const SEQUENCE_FILE_ACCEPT = '.gb,.gbk,.genbank,.fa,.fas,.fasta,.fna,.dna,.embl,.ape';
export const DOCUMENT_FILE_ACCEPT = '.mbproj,.mbmol,' + SEQUENCE_FILE_ACCEPT;

export function assertSequenceFile(file: { name: string }) {
  if (/\.ab1$/i.test(file.name)) throw businessError('AB1_VERIFICATION_ONLY');
}

