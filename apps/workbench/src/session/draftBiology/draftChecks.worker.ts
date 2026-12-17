import { i18n } from '@molbench/i18n/runtime';
import { serveTask } from '@molbench/ui/background';
import { createDraftCheckExecutor } from './executor.ts';

serveTask(createDraftCheckExecutor(language => i18n.changeLanguage(language)));
