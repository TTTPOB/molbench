import { serveTask } from '@molbench/ui/background';
import { createEditorSearch } from './searchTask.ts';

serveTask(createEditorSearch());
