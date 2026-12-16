import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import AddIcon from '@mui/icons-material/Add';
import { shallowEqual, useSelector } from 'react-redux';
import { Alert, Button, DialogContentText, Typography, Stack, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import DataTable from '../DataTable';
import ToolPanel from '../ToolPanel';
import PrimerForm from './PrimerForm';
import PrimerTableRow from './PrimerTableRow';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { Command } from '@molbench/protocol';

import ImportPrimersButton from './import_primers/ImportPrimersButton';
import { isCompleteOligoHybridizationSource, recordedPCR } from '@molbench/core/document/projectGraph';
import DownloadPrimersButton from './DownloadPrimersButton';
import useMultiplePrimerDetails from './primer_details/useMultiplePrimerDetails';
import { usePCRDetails } from './primer_details/usePCRDetails';
import RequestStatusWrapper from '../form/RequestStatusWrapper';

type Props = { onFindBindingSites?: WorkbenchView['openExistingPrimerBindings'] };
type LibraryChange = Omit<Command<'previewPrimerLibraryChange'>, 'operation'>;
type PrimerId = ProjectSnapshotData['primers'][number]['id'];
type LibraryState = { cloning: Pick<ProjectSnapshotData, 'primers' | 'sources'> };
type Deletion = { id: PrimerId; impact: ReturnType<WorkbenchView['primerDeletionImpact']> };

function PrimerList({ onFindBindingSites }: Props = {}) {
  const { t } = useTranslation('ui');
  const scopeId = React.useId();
  const context = useWorkbenchView();
  const findBindingSites = onFindBindingSites || context.openExistingPrimerBindings;
  const primers = useSelector((state: LibraryState) => state.cloning.primers, shallowEqual);
  const { commitProjectChange } = context;
  const readOnly = context.getHasDraft();
  const [error, setError] = React.useState('');
  const [deletion, setDeletion] = React.useState<Deletion | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const changeLibrary = (change: LibraryChange) => commitProjectChange({ operation: 'previewPrimerLibraryChange', ...change });
  const deletePrimer = async (id: PrimerId) => {
    const impact = context.primerDeletionImpact([id]);
    if (impact.blockedUses.length) {
      try { await changeLibrary({ deleteIds: [id], baseState: impact.baseState }); }
      catch (cause) { if (!(cause instanceof Error)) throw cause; setError(cause.message); }
      return;
    }
    setError(''); setDeletion({ id, impact });
  };
  const confirmDelete = async () => {
    if (!deletion) return;
    setDeleting(true);
    try { await changeLibrary({ deleteIds: [deletion.id], baseState: deletion.impact.baseState }); setError(''); setDeletion(null); }
    catch (cause) { if (!(cause instanceof Error)) throw cause; setError(cause.message); setDeletion(null); }
    finally { setDeleting(false); }
  };
  const addPrimer = (newPrimer: Parameters<React.ComponentProps<typeof PrimerForm>['submitPrimer']>[0]) => changeLibrary({ add: [newPrimer] });
  const editPrimer = (editedPrimer: Parameters<React.ComponentProps<typeof PrimerForm>['submitPrimer']>[0]) => changeLibrary({ update: [editedPrimer] });
  const [form, setForm] = React.useState<{ mode: 'add' } | { mode: 'edit'; id: PrimerId } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const editingPrimer = form?.mode === 'edit' ? primers.find(p => p.id === form.id) : undefined;
  const editingUsage = editingPrimer ? context.primerDeletionImpact([editingPrimer.id]) : null;
  const closeForm = () => setForm(null);
  React.useEffect(() => {
    if (form?.mode === 'edit' && !editingPrimer) setForm(null);
  }, [form, editingPrimer]);
  const sources = useSelector((state: LibraryState) => state.cloning.sources);
  const pcrSources = React.useMemo(() => sources
    .filter((source) => recordedPCR(source) || isCompleteOligoHybridizationSource(source)), [sources]);
  const { primerDetails, retryGetPrimerDetails, requestStatus: primerDetailsRequestStatus } = useMultiplePrimerDetails(primers);
  const { pcrDetails, retryGetPCRDetails, requestStatus: pcrDetailsRequestStatus } = usePCRDetails(pcrSources);

  const details = primerDetails.length > 0 ? primerDetails : primers.map((p) => ({ ...p, length: p.sequence.length }));
  return (
    <ToolPanel title={t('ui:primerLibrary.title') + t('ui:punct_count_suffix', { count: primers.length })} sx={{ height: '100%', boxSizing: 'border-box' }}>
      {error && <Alert severity="error">{error}</Alert>}
      <WorkbenchDialog open={!!deletion} onClose={() => setDeletion(null)} closeDisabled={deleting} hideCloseButton closeOnBackdrop fullWidth={false}
        title={t('collab:business.PRIMER_DELETE_TITLE')}
        actions={<><Button disabled={deleting} onClick={() => setDeletion(null)}>{t('collab:business.PRIMER_DELETE_CANCEL')}</Button>
          <Button variant="contained" color="error" disabled={deleting} onClick={confirmDelete}>{t('collab:business.PRIMER_DELETE_CONFIRM')}</Button></>}>
        <DialogContentText>{t('collab:business.PRIMER_DELETE_IMPACT', { count: deletion?.impact.bindingAnnotationCount ?? 0, molecules: deletion?.impact.moleculeCount ?? 0 })}</DialogContentText>
        <ul>{deletion?.impact.molecules.map(molecule => <li key={molecule.sequenceId}>{molecule.name} (#{molecule.sequenceId})</li>)}</ul>
      </WorkbenchDialog>
      <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ flexShrink: 0 }}>
        {!readOnly && <>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setForm({ mode: 'add' })}>{t('ui:add_primer')}</Button>
          <ImportPrimersButton addPrimers={add => changeLibrary({ add })} />
        </>}
        <DownloadPrimersButton primers={details} pcrDetails={pcrDetails} />
        <Button disabled={!primers.length || primerDetailsRequestStatus.status === 'loading' || pcrDetailsRequestStatus.status === 'loading'} onClick={() => { retryGetPrimerDetails(); retryGetPCRDetails(); }}>{t('ui:recheck_thermodynamics')}</Button>
      </Stack>
      <div>
        <RequestStatusWrapper requestStatus={primerDetailsRequestStatus} retry={() => { retryGetPrimerDetails(); retryGetPCRDetails(); }}>
          <RequestStatusWrapper requestStatus={pcrDetailsRequestStatus} retry={retryGetPCRDetails} />
        </RequestStatusWrapper>
      </div>
      <Typography id={scopeId} variant="body2" color="text.secondary">{t('ui:primerLibrary.scope')}</Typography>
      <DataTable fill stickyHeader sx={{ '& th, & td': { px: 0.75 }, '& thead th': { whiteSpace: 'nowrap' }, '& tbody td': { whiteSpace: 'normal' } }} aria-label={t('ui:primerLibrary.title')} aria-describedby={scopeId}>
        <TableHead>
          <TableRow>
            <TableCell>{t('ui:name')}</TableCell>
            <TableCell>{t('ui:sequence')}</TableCell>
            <TableCell>{t('ui:length')}</TableCell>
            <TableCell>Tm</TableCell>
            <TableCell>GC%</TableCell>
            <TableCell align="right">{t('ui:primerLibrary.actions')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {details.map((primer) => (
            <PrimerTableRow
              key={primer.id}
              primerDetails={primer}
              pcrDetails={pcrDetails}
              deletePrimer={deletePrimer}
              readOnly={readOnly}
              canBeDeleted
              onEditClick={id => setForm({ mode: 'edit', id })}
              onFindBindingSites={readOnly ? undefined : findBindingSites}
            />
          ))}
          {!details.length && <TableRow><TableCell colSpan={6}>{t('ui:primerLibrary.empty')}</TableCell></TableRow>}
        </TableBody>
      </DataTable>
      <WorkbenchDialog open={form?.mode === 'add' || !!editingPrimer} onClose={closeForm} closeDisabled={saving} hideCloseButton
        title={t(editingPrimer ? 'ui:edit_primer' : 'ui:add_primer')}>
        <PrimerForm
          key={editingPrimer?.id ?? 'add'}
          submitPrimer={editingPrimer ? editPrimer : addPrimer}
          cancelForm={closeForm}
          onSavingChange={setSaving}
          existingNames={primers.filter(p => p.id !== editingPrimer?.id).map(p => p.name)}
          sequenceHelpText={editingUsage && (editingUsage.moleculeCount || editingUsage.blockedUses.length) ? t('ui:used_primer_sequence_pending') : ''}
          primer={editingPrimer}
        />
      </WorkbenchDialog>
    </ToolPanel>
  );
}

export default PrimerList;
