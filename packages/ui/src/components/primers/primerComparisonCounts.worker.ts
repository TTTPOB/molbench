import { serveTask } from '../../background/index.ts';
import { createPrimerComparisonCountsExecutor } from './primerRestrictionTasks.ts';

serveTask(createPrimerComparisonCountsExecutor());
