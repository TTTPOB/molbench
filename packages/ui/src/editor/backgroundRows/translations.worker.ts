import { serveTask } from '../../background/index.ts';
import { createTranslationExecutor } from './executors.ts';

serveTask(createTranslationExecutor());
