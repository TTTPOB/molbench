import React from 'react';
import { Alert, Button } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { EnzymeCatalogContext, type EnzymeCatalogState } from './EnzymeCatalogContext';
import { getEnzymeGroups, validateEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { createEnzymeCatalog, emptyEnzymeCatalog } from '@molbench/utils/enzymeCatalog';
import type { EnzymeCatalog } from '@molbench/protocol/schema';
import useBackendRoute from '../hooks/useBackendRoute';
import useHttpClient from '../hooks/useHttpClient';



// An offline host can supply the catalog directly; the request path stays the default.
export default function EnzymeCatalogProvider({ children, catalog }: React.PropsWithChildren<{ catalog?: EnzymeCatalog }>) {
  const { t } = useTranslation('ui');
  const backendRoute = useBackendRoute(), httpClient = useHttpClient();
  const url = backendRoute('restriction_enzyme_list');
  const [attempt, setAttempt] = React.useState(0);
  const [state, setState] = React.useState<EnzymeCatalogState>({ catalog: emptyEnzymeCatalog, phase: 'loading' });
  const [groupWarning, setGroupWarning] = React.useState('');
  const retry = React.useCallback(() => setAttempt(value => value + 1), []);
  React.useEffect(() => {
    setState({ catalog: emptyEnzymeCatalog, phase: 'loading' });
    if (catalog) {
      const ready = createEnzymeCatalog(catalog);
      try { validateEnzymeGroups(getEnzymeGroups(), ready.byName); setGroupWarning(''); }
      catch (error) { setGroupWarning(error instanceof Error ? error.message : String(error)); } // Keep catalog usable; never silently delete unknown user names.
      setState({ catalog: ready, phase: 'ready' });
      return;
    }
    httpClient.get<EnzymeCatalog>(url).then(({ data }) => {
      const ready = createEnzymeCatalog(data);
      try { validateEnzymeGroups(getEnzymeGroups(), ready.byName); setGroupWarning(''); }
      catch (error) { setGroupWarning(error instanceof Error ? error.message : String(error)); } // Keep catalog usable; never silently delete unknown user names.
      setState({ catalog: ready, phase: 'ready' });
    })
      .catch((error: unknown) => setState({ catalog: emptyEnzymeCatalog, phase: 'error', error }));
  }, [url, httpClient, attempt, catalog]);
  const errorMessage = state.phase === 'error' ? (state.error instanceof Error ? state.error.message : String(state.error)) : '';
  return <EnzymeCatalogContext.Provider value={{ ...state, retry }}>
    {state.phase === 'error' && <Alert severity="error" action={<Button onClick={retry}>{t('ui:retry')}</Button>}>
      {t('ui:could_not_retrieve_enzymes_from_server')}{errorMessage ? ' · ' + errorMessage : ''}
    </Alert>}
    {groupWarning && <Alert severity="warning">{groupWarning}</Alert>}
    {children}
  </EnzymeCatalogContext.Provider>;
}
