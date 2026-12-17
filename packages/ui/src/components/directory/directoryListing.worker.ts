import { serveTask } from '../../background/index.ts';
import { projectDirectoryListing } from '@molbench/utils/browserDirectory';

serveTask(projectDirectoryListing);
