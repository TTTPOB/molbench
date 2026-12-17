import { serveTask } from '../../background/index.ts';
import { createPrimerOligoSitesExecutor } from './primerRestrictionTasks.ts';

serveTask(createPrimerOligoSitesExecutor());
