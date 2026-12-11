import React from 'react';
import MainAppBar from '@molbench/ui/components/navigation/MainAppBar';
import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { helpShortcuts, acceptsSequenceShortcut } from './workbenchShortcuts.ts';
import ShortcutHelp from './ShortcutHelp.tsx';
import { openUserGuide } from './userGuide.ts';

export default function WorkbenchHelp() {
  const [showShortcuts, setShowShortcuts] = React.useState(false);
  useCommandShortcuts(helpShortcuts, () => setShowShortcuts(true), acceptsSequenceShortcut);
  return <>
    <MainAppBar onOpenShortcuts={() => setShowShortcuts(true)} onOpenDocumentation={openUserGuide} />
    <ShortcutHelp open={showShortcuts} onClose={() => setShowShortcuts(false)} />
  </>;
}
