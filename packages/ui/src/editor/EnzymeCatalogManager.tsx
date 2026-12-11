import React from 'react';
import { t } from '@molbench/i18n';
import { createEnzymeGroup, deleteEnzymeGroup, getEnzymeGroups, renameEnzymeGroup, updateEnzymeGroup, useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import EnzymeCatalogDialog, { type EnzymeCatalogDialogProps } from './properties/EnzymeCatalogDialog';

/** This is the existing application decision port, restricted to the fields group actions use. */
export type RequestEnzymeGroupDecision = (decision: {
  title: string; message: string; options: { value: string; label: string; destructive?: boolean; primary?: boolean }[];
}) => Promise<unknown>;
type Actions = 'onCreateGroup' | 'onRenameGroup' | 'onUpdateGroup' | 'onDeleteGroup' | 'onRemoveMembers';
export interface EnzymeCatalogManagerProps extends Omit<EnzymeCatalogDialogProps, Actions | 'groups'> {
  requestDecision: RequestEnzymeGroupDecision;
}

/** Main and reference share one preference writer and the application's existing decision dialog. */
export default function EnzymeCatalogManager({ requestDecision, ...props }: EnzymeCatalogManagerProps) {
  const groups = useEnzymeGroups();
  const catalog = props.catalog.byName;
  const confirm = async (title: string, message: string) => await requestDecision({ title, message, options: [
    { value: 'cancel', label: t('ui:cancel') },
    { value: 'confirm', label: title, destructive: true, primary: true },
  ] }) === 'confirm';
  return <EnzymeCatalogDialog {...props} groups={groups}
    onCreateGroup={(name, names) => { createEnzymeGroup(name, names, catalog); }}
    onRenameGroup={(name, next) => { renameEnzymeGroup(name, next, catalog); }}
    onUpdateGroup={(name, names) => { updateEnzymeGroup(name, names, catalog); }}
    onDeleteGroup={async name => {
      if (!await confirm(t('ove:deleteGroup'), t('ove:deleteEnzymeGroup', { name }))) return false;
      deleteEnzymeGroup(name, catalog); return true;
    }}
    onRemoveMembers={async (name, names) => {
      if (!await confirm(t('ove:removeEnzymes'), t('ove:removeEnzymesFromGroup', { count: names.length, name }))) return false;
      const removed = new Set(names.map(value => value.toLowerCase()));
      updateEnzymeGroup(name, (getEnzymeGroups()[name] ?? []).filter(value => !removed.has(value.toLowerCase())), catalog);
      return true;
    }} />;
}
