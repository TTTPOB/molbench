import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { calculatePercentGC } from '@molbench/utils/sequenceManipulation';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';
import LoadingState from '../../components/LoadingState.tsx';

export interface SelectionInspectorProps {
  bases: string;
  conditionsKey: string;
  calculateTm: (bases: string) => Promise<number | null>;
}

// Query identity includes conditions, never viewport/layout or the document's analysis cache.
const SelectionTm = React.memo(function SelectionTm({ bases, conditionsKey, calculateTm }: SelectionInspectorProps) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  // oligotm needs two concrete bases. >60 nt uses the same calculator's long-sequence formula.
  const eligible = bases.length >= 2 && /^[ACGT]+$/i.test(bases);
  const request = useMemo(() => ({ bases, conditionsKey, eligible, attempt }), [bases, conditionsKey, eligible, attempt]);
  const latest = useRef({ request, calculateTm });
  latest.current = { request, calculateTm };
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const [answer, setAnswer] = useState<{ request: typeof request; value: number | null; error: unknown } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    // One request in flight; while it runs, intermediate pointer selections are overwritten.
    const drain = async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        let handled: typeof request;
        do {
          const job = latest.current;
          handled = job.request;
          if (!handled.eligible) return;
          try {
            const value = await job.calculateTm(handled.bases);
            if (mounted.current && latest.current.request === handled) setAnswer({ request: handled, value: Number.isFinite(value) ? value : null, error: null });
          } catch (error) {
            // Surface the current read-only query failure; stale errors cannot overwrite a new selection.
            if (mounted.current && latest.current.request === handled) setAnswer({ request: handled, value: null, error });
          }
        } while (mounted.current && latest.current.request !== handled);
      } finally { inFlight.current = false; }
    };
    void drain();
  }, [request]);
  if (!bases.length) return null;
  const current = eligible && answer?.request === request ? answer : null;
  const pending = eligible && !current;
  const previous = pending && answer?.error == null ? answer?.value : null;
  const value = current?.value ?? previous;
  return <Box data-testid="selection-tm-slot" aria-busy={pending || undefined}
    sx={{ width: 102, flexGrow: 1, maxWidth: 220, minWidth: 102, height: 32, display: 'flex', alignItems: 'center' }}>
    <LoadingState active={pending} variant="inline" layout="inline" errorOverflow="ellipsis" label={t('ui:editorControls.tmPending')}
      error={current?.error != null ? t('ui:editorControls.tmFailed', { reason: errorDisplayMessage(current.error) }) : undefined}
      onRetry={current?.error != null ? () => setAttempt(attempt => attempt + 1) : undefined}>
      {value != null ? <Typography data-testid="selection-tm" variant="caption" noWrap
        color={pending ? 'text.secondary' : 'text.primary'} title={pending ? t('ui:editorControls.tmPending') : undefined}>
        {t('ui:editorControls.selectionTm', { value: formatMeltingTemperature(value) })}
      </Typography> : <Typography data-testid="selection-tm-unavailable" variant="caption">{t('ui:editorControls.tmUnavailable')}</Typography>}
    </LoadingState>
  </Box>;
});

const SelectionLength = React.memo(function SelectionLength({ count }: { count: number }) {
  const { t } = useTranslation();
  return <Typography data-testid="selection-length" variant="caption" sx={{ whiteSpace: 'nowrap' }}>{t('ui:editorControls.selectionLength', { count })}</Typography>;
});
const SelectionGc = React.memo(function SelectionGc({ value }: { value: string | null }) {
  const { t } = useTranslation();
  return value == null ? null : <Typography data-testid="selection-gc" variant="caption" sx={{ whiteSpace: 'nowrap' }}>{t('ui:editorControls.selectionGc', { value })}</Typography>;
});

export default React.memo(function SelectionInspector(props: SelectionInspectorProps) {
  const gc = useMemo(() => props.bases.length ? calculatePercentGC(props.bases).toFixed(1) : null, [props.bases]);
  return <Stack direction="row" alignItems="center" spacing={1}
    sx={{ display: props.bases.length ? 'flex' : 'none', flex: '1 1 215px', maxWidth: 360, minWidth: 'min-content', minHeight: 32 }}>
    {props.bases.length > 0 && <SelectionLength count={props.bases.length} />}
    <SelectionGc value={gc} />
    <SelectionTm {...props} />
  </Stack>;
});
