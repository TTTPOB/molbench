import { serveTask } from '@molbench/ui/background';
import { createComparisonModelExecutor } from './MaterialComparisonModel.ts';

serveTask(createComparisonModelExecutor());
