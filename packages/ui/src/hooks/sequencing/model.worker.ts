import { serveTask } from '../../background/index.ts';
import { projectSavedReads } from '@molbench/core/editor/sequencingAlignment';

serveTask(projectSavedReads);
