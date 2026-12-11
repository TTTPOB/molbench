import type { Command } from '@molbench/protocol';
import type { CommandResult } from '../../../bridge/session.ts';

export type WorkspaceCommandInput<Input extends Command> = Input extends unknown
  ? NonNullable<Input['file']> extends never ? Input
    : { [Key in keyof Input]: Key extends 'file' ? Input[Key] | File : Input[Key] }
  : never;

export type WorkspaceRun = <Input extends Command>(command: WorkspaceCommandInput<Input>) => Promise<CommandResult<Input['operation']>>;
