import { useContext, useMemo } from 'react';
import { MenuItem } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import type { EditorAnnotationTarget } from './annotationHit';
import { annotationCopyText, primerCopyText, type CopyText } from './annotationCopy';
import SequenceAnalysisContext from './SequenceAnalysisContext';

type Callbacks = { close: () => void; reportError: (message: string) => void };

function CopyItems({ text, close, reportError, enzyme }: Callbacks & { text: CopyText; enzyme?: boolean }) {
  const { t } = useTranslation();
  const copy = async (value: string) => {
    close();
    try { await navigator.clipboard.writeText(value); }
    catch { reportError(t('ui:objectMenu.copyFailed')); }
  };
  const item = (value: string | null | undefined, label: string) => value
    ? <MenuItem onClick={() => void copy(value)}>{label}</MenuItem> : null;
  return <>
    {item(text.nameSequence, t('ui:objectMenu.copyNameSequence'))}
    {item(text.sequence, t(enzyme ? 'ove:copyRecognitionSite' : 'ui:copy_sequence'))}
    {item(text.reverseComplement, t('ove:copyReverseComplement'))}
    {item(text.protein, t('ui:objectMenu.copyProtein'))}
    {item(text.name, t(enzyme ? 'ui:objectMenu.copyEnzymeName' : 'ui:objectMenu.copyName'))}
    {item(text.coordinates, t('ui:objectMenu.copyLocation'))}
  </>;
}

export function AnnotationCopyItems({ target, ...callbacks }: Callbacks & { target: EditorAnnotationTarget }) {
  const frame = useContext(SequenceAnalysisContext);
  const paint = target.ref.collection === 'primers' && frame?.phase === 'ready' && frame.source.sequenceId === target.ref.sequenceId && frame.source.molecule === target.molecule
    ? frame.analysis.primerDisplayProjection?.[String(target.ref.id)] : undefined;
  const text = useMemo(() => annotationCopyText(target, paint), [target, paint]);
  return <CopyItems {...callbacks} text={text} enzyme={target.ref.collection === 'cutsites'} />;
}

export function PrimerCopyItems({ name, sequence, ...callbacks }: Callbacks & { name: string; sequence: string }) {
  return <CopyItems {...callbacks} text={primerCopyText(name, sequence)} />;
}
