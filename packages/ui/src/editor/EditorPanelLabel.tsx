import React from 'react';
import { useTranslation } from '@molbench/i18n';
import type { EditorViewPanel } from '../config/sequenceViewPanels';

const builtInNames = new Map<string, readonly string[]>([
  ['map', ['Map']],
  ['sequencing', ['Alignments']],
  ['sequence', ['Sequence', 'Sequence Map']],
  ['properties', ['Properties']],
  ['digestTool', ['New Digest']],
]);

type Props = Pick<EditorViewPanel, 'id' | 'name'> & { fallback: React.ReactNode };

/** Translate built-in panel defaults, never caller-supplied custom tab names. */
export default function EditorPanelLabel({ id, name, fallback }: Props) {
  const { t } = useTranslation('ove');
  const defaults = builtInNames.get(id);
  if (!defaults || (name && !defaults.includes(name))) return <>{fallback}</>;
  return <>{t('panels.' + id)}</>;
}
