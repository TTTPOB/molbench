import React from 'react';
import { SourceParametersContext } from './sourceParameters';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Button, Alert } from '@mui/material';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import { file2base64 } from '@molbench/utils/browserFileReaders';
import SourceFile from './SourceFile';
import SourceRepositoryId from './SourceRepositoryId';
import SourceRestriction from './SourceRestriction';
import SourceAssembly from './SourceAssembly';
import SourceTypeSelector from './SourceTypeSelector';
import { sourceTypeCategory } from './sourceTypeCategory';
import SourcePCRorHybridization from './SourcePCRorHybridization';
import SourceHomologousRecombination from './SourceHomologousRecombination';
import { SourceGenomeRegion } from './SourceGenomeRegion';
import SourceManuallyTyped from './SourceManuallyTyped';
import SourcePolymeraseExtension from './SourcePolymeraseExtension';
import CollectionSource from './CollectionSource';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import SourceCopySequence from './SourceCopySequence';

type StoredSource = ValidatedProject['strategy']['sources'][number];
type FormSource = StoredSource | NewSourceDraft;
interface SourceFormProps {
  source: FormSource; primerPair?: ReturnType<WorkbenchView['getPrimerEnzymePair']>;
  allowSidebarSelection?: boolean; showTypeSelector?: boolean; autoOpenFile?: boolean; hideTaskActions?: boolean; hideInputs?: boolean;
  previewOperation: WorkbenchView['previewOperation']; previewMaterial: WorkbenchView['previewMaterial'];
}
function isStoredSource(source: FormSource): source is StoredSource { return source.id !== undefined; }
function isSourceOfType<Type extends StoredSource['type']>(source: FormSource, type: Type): source is FormSource & { type: Type } {
  return source.type === type;
}

// There are several types of source, this components holds the common part,
// which for now is a select element to pick which kind of source is created
export function SourceForm({ source, primerPair, allowSidebarSelection = false, showTypeSelector = true, autoOpenFile = false, hideTaskActions = false, hideInputs = false, previewOperation: preview, previewMaterial: materialPreview }: SourceFormProps) {
  const view = useWorkbenchView();
  const { t } = useTranslation('ui');
  const task = React.useSyncExternalStore(view.subscribeTaskDraft ?? (() => () => {}), view.getTaskDraft ?? (() => null));
  const targetSourceId = source.id ?? null;
  const ownTask = task?.targetSourceId === targetSourceId ? task : null;
  const sourceType = typeof ownTask?.parameters.sourceType === 'string' ? ownTask.parameters.sourceType : source.type;
  source = { ...source, type: sourceType } as FormSource;
  const method = sourceTaskMethod(sourceType);
  const inputIds = source.input.map(ref => ref.sequence);
  let specificSource: React.ReactNode = null;
  const templateOnlySources = ['CollectionSource'];
  const [requestStatus, setRequestStatus] = React.useState<React.ComponentProps<typeof SourceRepositoryId>['requestStatus']>({ status: null, message: '' });
  const runPreview = async <Input,>(callback: (command: Input) => Promise<unknown>, command: Input) => {
    setRequestStatus({ status: 'loading', message: '' });
    try { await view.flushTaskDraft?.(); const result = await callback(command); setRequestStatus({ status: null, message: '' }); return result; }
    catch (error) { setRequestStatus({ status: 'error', message: errorDisplayMessage(error) }); }
  };
  const previewOperation = (command: Parameters<WorkbenchView['previewOperation']>[0]) => runPreview(async input => {
    await view.updateTaskDraft?.({ method: input.method, targetSourceId: input.targetSourceId ?? null, inputIds: view.getTaskDraft()?.inputIds ?? (input.inputIds ? [...input.inputIds] : inputIds), parameters: { ...input, source: { ...input.source, type: sourceType } } });
    return view.previewTaskDraft ? view.previewTaskDraft() : preview({ ...input, source: { ...input.source, type: sourceType } });
  }, command);
  const previewMaterial = (command: Parameters<WorkbenchView['previewMaterial']>[0]) => runPreview(async input => {
    const file = input.file instanceof File ? { name: input.file.name, type: input.file.type, lastModified: input.file.lastModified, contentBase64: await file2base64(input.file) } : input.file;
    await view.updateTaskDraft?.({ method: input.method, targetSourceId: input.targetSourceId ?? null, parameters: { source: input.source, formValues: input.formValues, ...(file ? { file } : {}) } });
    return view.previewTaskDraft ? view.previewTaskDraft() : materialPreview(input);
  }, command);
  const category = sourceTypeCategory(sourceType);
  switch (category) {
    case 'UploadedFileSource':
      specificSource = <SourceFile {...{ source, requestStatus, previewMaterial, allowSidebarSelection }} autoOpen={autoOpenFile} />; break;
    case 'RestrictionEnzymeDigestionSource':
      specificSource = <SourceRestriction {...{ source, requestStatus, previewOperation }} />; break;
    case 'RepositoryIdSource':
      specificSource = <SourceRepositoryId {...{ source, requestStatus, previewMaterial }} />; break;
    case 'LigationSource':
    case 'GibsonAssemblySource':
    case 'OverlapExtensionPCRLigationSource':
    case 'InFusionSource':
    case 'InVivoAssemblySource':
    case 'GatewaySource':
    case 'CreLoxRecombinationSource':
    case 'RecombinaseSource':
    case 'RestrictionAndLigationSource':
      specificSource = isSourceOfType(source, category) ? <SourceAssembly {...{ source, requestStatus, previewOperation, hideInputs }} /> : null; break;
    case 'HomologousRecombinationSource':
      specificSource = <SourceHomologousRecombination {...{ source, requestStatus, previewOperation }} />; break;
    case 'PCRSource':
      specificSource = <SourcePCRorHybridization {...{ source, requestStatus, previewOperation, primerPair }} />; break;
    case 'GenomeCoordinatesSource':
      specificSource = <SourceGenomeRegion {...{ source, requestStatus, previewMaterial }} />; break;
    case 'ManuallyTypedSource':
      specificSource = <SourceManuallyTyped {...{ source, requestStatus, previewMaterial }} />; break;
    case 'CRISPRSource':
      specificSource = <SourceHomologousRecombination {...{ source, requestStatus, previewOperation }} />; break;
    case 'OligoHybridizationSource':
      specificSource = <SourcePCRorHybridization {...{ source, requestStatus, previewOperation, primerPair }} />; break;
    case 'PolymeraseExtensionSource':
      specificSource = isStoredSource(source) && <SourcePolymeraseExtension {...{ source, requestStatus, previewOperation }} />; break;
    case 'CollectionSource':
      specificSource = isStoredSource(source) && <CollectionSource {...{ source, requestStatus, previewMaterial }} />; break;
    case 'CopySequence':
      specificSource = <SourceCopySequence {...{ source }} />; break;
    default:
      break;
  }

  return (
    <SourceParametersContext.Provider value={{ targetSourceId, method, inputIds, onError: error => setRequestStatus({ status: 'error', message: errorDisplayMessage(error) }) }}><div className="source-form">
      {task && !ownTask && <Alert severity="info">{t('taskDraft.otherTask')}</Alert>}
      {ownTask && !hideTaskActions && <Button color="error" variant="text" onClick={() => {
        void view.requestDecision({ title: t('taskDraft.closeTitle'), message: t('taskDraft.discardWarning'), options: [
          { value: 'keep', label: t('ui:cancel') }, { value: 'discard', label: t('taskDraft.discard'), destructive: true, primary: true },
        ] }).then(choice => choice === 'discard' ? view.discardTaskDraft() : undefined)
          .catch(error => setRequestStatus({ status: 'error', message: errorDisplayMessage(error) }));
      }}>{t('taskDraft.discard')}</Button>}
      {showTypeSelector && !templateOnlySources.some(type => type === sourceType) && (<SourceTypeSelector {...{ source }} />)}
      <React.Fragment key={`${targetSourceId}-${sourceType}`}>{specificSource}</React.Fragment>
    </div></SourceParametersContext.Provider>
  );
}
