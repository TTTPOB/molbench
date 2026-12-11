import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Box } from '@mui/material';
import MainLinearMap from '../editor/maps/MainLinearMap.tsx';
import MainCircularMap from '../editor/maps/MainCircularMap.tsx';

export interface MapViewProps extends Partial<Pick<React.ComponentProps<typeof MainCircularMap>, 'width' | 'height' | 'paneId' | 'readOnly'>> {
  mapLayout?: 'linear' | 'circular';
  dimensions?: { width: number; height: number };
  tabHeight?: number;
}

export default function MapView({ mapLayout = 'linear', height, ...props }: MapViewProps) {
  const { t } = useTranslation('ui');
  const viewHeight = Math.max(0, props.dimensions?.height ?? height ?? 0);
  const viewWidth = Math.max(0, props.dimensions?.width ?? props.width ?? 0);
  return <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }} aria-label={t('map_display_' + mapLayout)} data-testid="map-view-canvas">
      {mapLayout === 'circular'
        ? <MainCircularMap width={viewWidth} height={viewHeight} paneId={props.paneId} readOnly={props.readOnly} />
        : <MainLinearMap width={viewWidth} paneId={props.paneId} readOnly={props.readOnly} />}
    </Box>
  </Box>;
}
