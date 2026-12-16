import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { editorPanelName, type EditorViewPanel } from '../config/sequenceViewPanels';

type Props = Pick<EditorViewPanel, 'id' | 'name'> & { fallback: React.ReactNode };

export default function EditorPanelLabel({ id, name, fallback }: Props) {
  const { t } = useTranslation('ove');
  return <>{editorPanelName({ id, name }, t) || fallback}</>;
}
