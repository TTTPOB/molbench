import React from 'react';
import type { SequenceMenuCommand } from './sequenceToolCommands';

type FileCommands = Readonly<Record<'print' | 'exportLocalSequence', SequenceMenuCommand>>;
export const SequenceFileCommands = React.createContext<FileCommands | null>(null);
export const PublishSequenceFileCommands = React.createContext<((commands: FileCommands | null) => void) | null>(null);

// The editor owns these commands even when its toolbar is portalled into the file bar.
export function SequenceFileCommandProvider({ children }: React.PropsWithChildren) {
  const [commands, publish] = React.useState<FileCommands | null>(null);
  return <PublishSequenceFileCommands.Provider value={publish}>
    <SequenceFileCommands.Provider value={commands}>{children}</SequenceFileCommands.Provider>
  </PublishSequenceFileCommands.Provider>;
}
