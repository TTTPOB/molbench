import { spawnSync, execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { createCollabController, parseProjectArchive, serializeProjectArchive } from '@molbench/core';
import { moleculeFromSequenceData, project } from '@molbench/core/builders';
import { prepareProjectChange } from '@molbench/core/operations/projectChanges';
import { projectBaseSequenceData } from '@molbench/core/sequenceProjection';

test('a circular molecule supports annotation preview, commit, undo, redo and archive round-trip', async () => {
  const controller = createCollabController({ project: project({ materials: [moleculeFromSequenceData({
    name: 'Synthetic', sequence: 'ACGT'.repeat(8), circular: true, features: [], primers: [], extraLines: [],
  })] }) });
  const before = controller.getState();
  const sequenceId = before.project.strategy.sequences[0].id;
  const features = () => projectBaseSequenceData(controller.getState().project, sequenceId).features;
  const annotation = { collection: 'features', id: 'synthetic-feature', name: 'Example', type: 'misc_feature',
    location: { operator: 'join', parts: [{ span: { start: 2, end: 8 }, strand: 1 }] } };
  const candidate = prepareProjectChange(before.project, { operation: 'previewAnnotationChange',
    changes: [{ sequenceId, upsert: [annotation] }] });
  controller.acceptPreview({ baseState: before.baseState, method: 'annotations', candidates: [{ ...candidate, candidateId: 'smoke' }] });
  expect(features()).toEqual([]);
  controller.commitCandidate({ candidateId: 'smoke' });
  const committed = controller.getState().history.cursor;
  expect(features()).toMatchObject([{ id: annotation.id }]);
  controller.dispatch({ type: 'jump', cursor: before.history.cursor });
  expect(features()).toEqual([]);
  controller.dispatch({ type: 'jump', cursor: committed });
  const archive = await parseProjectArchive(await serializeProjectArchive(controller.exportProject()));
  expect(features()).toMatchObject([{ id: annotation.id }]);
  expect(projectBaseSequenceData(archive.project, sequenceId)).toMatchObject({ circular: true, features: [{ id: annotation.id }] });
});

test('CLI help works without any services running', () => {
  const help = execFileSync(process.execPath, ['apps/cli/bin/molbench.ts', '--help'], { encoding: 'utf8' });
  expect(help).toMatch(/molbench/);
  expect(help).toContain('--help');
});

test('algorithm API exposes version and enzyme catalog', (context) => {
  const result = spawnSync('uv', ['run', '--no-sync', '--no-default-groups', 'python', '-c', String.raw`
import asyncio
import importlib.util
import sys

if importlib.util.find_spec('molbench_api') is None:
    sys.exit(77)

import httpx
from molbench_api.main import app

async def main():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url='http://localhost') as client:
        version = await client.get('/version')
        version.raise_for_status()
        assert version.json()['backend_version']
        catalog = await client.get('/restriction_enzyme_list')
        catalog.raise_for_status()
        assert catalog.json()['enzymes']

asyncio.run(main())
`], { encoding: 'utf8', timeout: 20_000 });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' || result.status === 77) {
    context.skip('Install uv and run uv sync --locked --no-default-groups to enable the API smoke check.');
    return;
  }
  if (result.error) throw result.error;
  expect(result.status, result.stderr || result.stdout).toBe(0);
}, 25_000);
