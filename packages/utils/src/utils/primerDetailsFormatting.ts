export const formatGcContent = (gcContent: number | null | undefined) => (typeof gcContent === 'number' && Number.isFinite(gcContent) ? Number((gcContent * 100).toFixed(0)) : '');
export const formatMeltingTemperature = (meltingTemperature: number | null | undefined) => (typeof meltingTemperature === 'number' && Number.isFinite(meltingTemperature) ? Number(meltingTemperature.toFixed(1)) : '');
export const formatDeltaG = (deltaG: number | null | undefined) => (typeof deltaG === 'number' && Number.isFinite(deltaG) ? Number(deltaG.toFixed(0)) : '');
