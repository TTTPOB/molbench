import { serveTask } from '@molbench/ui/background';
import { searchMaterials } from '../searchTask.ts';

serveTask(searchMaterials);
