import type { TaskDraft } from '@molbench/core/document/taskDraft';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import { startingSourceOptions } from '@molbench/ui/components/sources/startingSourceOptions';

// Availability can change while a task is collapsed; its discard policy must not.
const startingMethods = new Set(startingSourceOptions({ externalRequestsEnabled: true }, true)
  .map(choice => sourceTaskMethod(choice.type)));

export function isStartingMaterialTask(task: TaskDraft | null | undefined): boolean {
  return task?.targetSourceId === null && startingMethods.has(task.method);
}
