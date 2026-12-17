import { serveTask } from '../../background/index.ts';
import { createCutsiteExecutor } from './executors.ts';

serveTask(createCutsiteExecutor());
