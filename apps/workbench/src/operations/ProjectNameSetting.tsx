import React from 'react';
import { TextField } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { useProjectChanges, useProjectView } from '@molbench/ui/components/WorkbenchViewContext';

export default function ProjectNameSetting({ busy }: { busy: boolean }) {
  const { t } = useTranslation('collab');
  const { getProjectName, getHasDraft } = useProjectView();
  const { onRenameProject } = useProjectChanges();
  const projectName = getProjectName(), hasDraft = getHasDraft();
  const [name, setName] = React.useState(projectName);
  React.useEffect(() => setName(projectName), [projectName]);
  const confirm = () => {
    const next = name.trim();
    if (!next || next === projectName || hasDraft || busy) {
      setName(projectName);
      return;
    }
    void onRenameProject(next).then(result => {
      if (result === undefined) setName(getProjectName());
    });
  };
  return <TextField size="small" label={t('scheme.projectName')} value={hasDraft ? projectName : name}
    helperText={t('scheme.projectNameHint')} disabled={busy || hasDraft}
    onChange={event => setName(event.target.value)} onBlur={confirm}
    onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLElement) event.target.blur(); }}
    sx={{ m: 2, width: 320 }} />;
}
