import React from 'react';
import { Tooltip } from '@mui/material';
import EnzymeViewer from "./EnzymeViewer";
import type { CatalogEntry } from '@molbench/utils/enzymeCatalog';

interface Props { enzyme?: CatalogEntry | null; summary?: React.ReactNode; children: React.ReactElement; placement?: React.ComponentProps<typeof Tooltip>['placement'] }

// Long two-pair diagrams keep their native cell width and stay inside the paper; they scroll there, so the tooltip stays hoverable.
export default function EnzymeTooltip({ enzyme, summary, children, placement }: Props) {
  return <Tooltip describeChild disableInteractive={false} placement={placement} title={<span>{summary}{enzyme && <EnzymeViewer enzyme={enzyme} />}</span>}
    componentsProps={{ tooltip: { sx: { maxWidth: 'min(640px, calc(100vw - 24px))', overflowX: 'auto' } } }}>{children}</Tooltip>;
}
