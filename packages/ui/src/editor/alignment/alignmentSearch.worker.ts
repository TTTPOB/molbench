import { serveTask } from '../../background/index.ts';
import { createAlignmentSearch } from './alignmentSearch';

serveTask(createAlignmentSearch());
