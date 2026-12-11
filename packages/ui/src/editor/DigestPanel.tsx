import React from 'react';
import { Alert, Button, Stack } from '@mui/material';
import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import type { Boundary, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { CanonicalCutsite } from '@molbench/core/editor/cutsites';
import { restrictionDigest, type DigestFragment } from '@molbench/core/restrictionDigest';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { defaultGelLadders, useGelLadders, validateGelLadder } from '@molbench/utils/gelLadders';
import { downloadFile } from '@molbench/utils/browserFileAccess';
import LocalFilePicker from '../components/LocalFilePicker';
import WorkbenchDialog from '../components/dialogs/WorkbenchDialog';
import EnzymeFilter, { type EnzymeFilterProps } from './controls/EnzymeFilter';
import EnzymeSiteInfo from './properties/EnzymeSiteInfo';
import EnzymeCatalogManager, { type RequestEnzymeGroupDecision } from './EnzymeCatalogManager';
import VirtualDigest from './VirtualDigest';

export interface DigestPanelProps extends Omit<EnzymeFilterProps, 'groups' | 'onManage' | 'onInfo'> {
  sites: readonly CanonicalCutsite[]; context: CoordinateContext;
  partial: boolean; onPartialChange: (partial: boolean) => void;
  selectedSpan?: Span | null; onSelectFragment: (fragment: DigestFragment) => void;
  onSelectSite: (site: CanonicalCutsite, boundary: Boundary | null) => void;
  onFragmentContextMenu?: (fragment: DigestFragment, event: React.MouseEvent) => void;
  onCopyGel: (element: HTMLElement) => Promise<void>;
  requestDecision: RequestEnzymeGroupDecision;
}

/** Compose the shared controls from canonical facts, never a second DNA scan or document store. */
export default function DigestPanel(props: DigestPanelProps) {
  const { t } = useTranslation('ove');
  const groups = useEnzymeGroups();
  const [custom, setCustom, persistence] = useGelLadders();
  const ladders = React.useMemo(() => [...defaultGelLadders, ...custom], [custom]);
  const [selectedLadder, setSelectedLadder] = React.useState(defaultGelLadders[0].value);
  const [adding, setAdding] = React.useState(false);
  const [managing, setManaging] = React.useState(false);
  const [info, setInfo] = React.useState<string | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const { sites, visibleNames, catalog, context, partial } = props;
  const analysis = React.useMemo(() => {
    const names = new Set(visibleNames.map(name => name.toLowerCase()));
    return restrictionDigest({ sites: sites.filter(site => names.has(site.enzyme.name?.toLowerCase() ?? '')),
      sequenceLength: context.length, circular: context.circular, partial });
  }, [sites, visibleNames, context.length, context.circular, partial]);
  const copyRecognition = (sequence: string) => navigator.clipboard.writeText(sequence);
  const remove = async () => {
    setError(null);
    try {
      const result = await props.requestDecision({ title: t('ui:virtualDigest.deleteLadder'), message: t('deleteLadder'), options: [
        { value: 'cancel', label: t('ui:cancel') }, { value: 'delete', label: t('ui:virtualDigest.deleteLadder'), destructive: true, primary: true },
      ] });
      if (result !== 'delete') return;
      setCustom(current => current.filter(ladder => ladder.value !== selectedLadder));
      setSelectedLadder(defaultGelLadders[0].value);
    } catch (cause) { setError(cause); }
  };
  const upload = async (files: File[]) => {
    if (!files.length) return;
    const ladder = validateGelLadder(JSON.parse(await files[0].text()));
    if (ladders.some(existing => existing.value === ladder.value)) throw new Error(t('ui:virtualDigest.duplicateLadder', { value: ladder.value }));
    setCustom(current => [...current, ladder]); setSelectedLadder(ladder.value); setAdding(false);
  };
  const filter = <EnzymeFilter {...props} groups={groups} onManage={() => setManaging(true)} onInfo={setInfo} />;
  return <Stack sx={{ height: '100%', minHeight: 0, overflow: 'hidden' }}>
    {!persistence.isPersistent && <Alert severity="error" action={<Button onClick={() => setCustom(current => [...current])}>{t('ui:retry')}</Button>}>{t('ui:virtualDigest.laddersNotSaved')}</Alert>}
    {error != null && <Alert severity="error">{errorDisplayMessage(error)}</Alert>}
    {props.phase === 'ready' ? <VirtualDigest analysis={analysis} context={context} partial={partial} onPartialChange={props.onPartialChange}
      selectedSpan={props.selectedSpan} onSelectFragment={props.onSelectFragment} onFragmentContextMenu={props.onFragmentContextMenu}
      ladders={ladders} selectedLadder={selectedLadder} onLadderChange={setSelectedLadder} customLadder={custom.some(ladder => ladder.value === selectedLadder)}
      onAddLadder={() => setAdding(true)} onDeleteLadder={remove} onCopyGel={props.onCopyGel}
      enzymeFilter={filter} /> : filter}
    <EnzymeCatalogManager open={managing} onClose={() => setManaging(false)} catalog={catalog} phase={props.phase} error={props.error} retry={props.retry}
      countsByName={props.countsByName} currentNames={visibleNames} onInfo={setInfo} onCopyRecognition={copyRecognition} requestDecision={props.requestDecision} />
    {info != null && <EnzymeSiteInfo open onClose={() => setInfo(null)} name={info} catalog={catalog} phase={props.phase} error={props.error} retry={props.retry}
      sites={sites} coordinateContext={context} groups={groups} onSelectSite={props.onSelectSite} onCopyRecognition={copyRecognition} />}
    <WorkbenchDialog open={adding} onClose={() => setAdding(false)} title={t('addLadder')} maxWidth="sm" leadingAction={undefined} contentSx={undefined} actions={<Button onClick={() => setAdding(false)}>{t('ui:close')}</Button>}>
      <Stack spacing={2}>
        <LocalFilePicker label={t('uploadANewLadderJsonFile')} accept=".json" onFiles={upload} />
        <Button onClick={() => downloadFile(JSON.stringify({ value: 'exampleRuler', label: t('ui:virtualDigest.exampleLadder'), markings: [40000,20000,8000,3000,1500,900,440,333,222,17] }, null, 2), 'exampleLadderFile.json', { type: 'application/json' })}>{t('downloadExampleFile')}</Button>
      </Stack>
    </WorkbenchDialog>
  </Stack>;
}
