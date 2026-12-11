import React from 'react';
import { Tooltip } from '@mui/material';
import type { SvgIconProps } from '@mui/material';
import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import CircleOutlined from '@mui/icons-material/CircleOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import HorizontalRule from '@mui/icons-material/HorizontalRule';
import LinkOutlined from '@mui/icons-material/LinkOutlined';

import { useTranslation } from '@molbench/i18n';

export default function EntityTypeIcon({ type, circular, fontSize = 'small' }: { type: 'project' | 'dna' | 'folder' | 'reference'; circular?: boolean | null; fontSize?: SvgIconProps['fontSize'] }) {
  const { t } = useTranslation('ui');
  const kind = type === 'dna' ? (circular === true ? 'circularDna' : circular === false ? 'linearDna' : 'dnaFile') : type;
  const Icon = { project: AccountTreeOutlined, circularDna: CircleOutlined, linearDna: HorizontalRule, dnaFile: DescriptionOutlined, folder: FolderOutlined, reference: LinkOutlined }[kind];
  // Keep the SVG hidden from the parent control's accessible name.
  return <Tooltip title={t('entityTypes.' + kind)}><Icon fontSize={fontSize} color="inherit" /></Tooltip>;
}
