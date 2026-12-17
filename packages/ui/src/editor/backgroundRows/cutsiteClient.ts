import { defineTask } from '../../background/index.ts';
import { createCutsiteExecutor } from './executors.ts';

export const createCutsiteClient = defineTask(() => new Worker(new URL('./cutsites.worker.ts', import.meta.url), { type: 'module' }), createCutsiteExecutor);
