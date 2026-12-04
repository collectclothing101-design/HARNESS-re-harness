import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptCompletedRun, projectWorkflowState, WorkflowRunner } from '../dist/index.js';

const manifest = {
  schemaVersion: '1.0.0', packageVersion: '1.7.0', name: 'runner-demo',
  upstream: { repository: 'https://github.com/revfactory/harness', commit: 'cceac68ea1d0ad198ef4b7b906cd238375836387' },
  agents: [{ id: 'builder', role: 'implementation', modelTier: 'balanced', skills: [], tools: [] }],
  skills: [],
  workflows: [{ id: 'flow', pattern: 'pipeline', executionMode: 'workflow-orchestration', nodes: [{ id: 'build', agent: 'builder' }, { id: 'review', agent: 'builder' }], edges: [{ from: 'build', to: 'review' }], reviewGates: ['review'] }],
  runtimeRequirements: ['workflows', 'review-gates', 'artifacts']
};

test('workflow runner persists state, retries nodes, records artifacts, and enforces review gates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hrh-run-'));
  let buildAttempts = 0;
  const runner = new WorkflowRunner({ stateDirectory: dir, retries: 1, review: async () => true });
  const state = await runner.run(manifest, 'flow', async ({ node }) => {
    if (node.id === 'build' && buildAttempts++ === 0) throw new Error('transient');
    return { output: `${node.id}-done`, artifacts: [{ name: `${node.id}.txt`, uri: `artifact://${node.id}` }] };
  });
  assert.equal(state.status, 'completed');
  assert.equal(state.nodes.build.attempts, 2);
  assert.equal(state.nodes.review.review, 'approved');
  assert.equal(state.artifacts.length, 2);
  assert.equal(state.kind, 'canonical-execution-state');
  assert.equal(state.stateSchemaVersion, 1);
  assert.match(state.stateHash, /^[a-f0-9]{64}$/);
  assert.ok(state.revision > 0);
  assert.equal(JSON.parse(await readFile(join(dir, `${state.runId}.json`), 'utf8')).status, 'completed');
  assert.deepEqual(await acceptCompletedRun(dir, state.runId, state.revision), state);
  const projection = projectWorkflowState(state, 'codex');
  assert.equal(projection.kind, 'provider-projection');
  assert.equal(projection.source.runId, state.runId);
  assert.equal('status' in projection, false);
  projection.nodes.build.status = 'failed';
  assert.equal(state.nodes.build.status, 'completed');
  await assert.rejects(acceptCompletedRun(dir, projection), /canonical run id/);
  await assert.rejects(acceptCompletedRun(dir, state.runId, 0), /positive integer/);
  await assert.rejects(acceptCompletedRun(dir, state.runId, state.revision - 1), /stale/);

  const path = join(dir, `${state.runId}.json`);
  const partial = JSON.parse(await readFile(path, 'utf8'));
  partial.nodes.review.status = 'pending';
  await writeFile(path, `${JSON.stringify(partial)}\n`);
  await assert.rejects(acceptCompletedRun(dir, state.runId), /integrity|completed/);
});

test('workflow runner stops on rejected review', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hrh-run-'));
  const runner = new WorkflowRunner({ stateDirectory: dir, review: async () => false });
  await assert.rejects(runner.run(manifest, 'flow', async () => ({ output: 'done' })), /rejected/);
  const [filename] = await readdir(dir);
  const failed = JSON.parse(await readFile(join(dir, filename), 'utf8'));
  await assert.rejects(acceptCompletedRun(dir, failed.runId), /not completed/);
});

test('running workflow state cannot be accepted as success', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hrh-run-'));
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const runner = new WorkflowRunner({ stateDirectory: dir, review: async () => true });
  const pending = runner.run(manifest, 'flow', async ({ node }) => {
    if (node.id === 'build') await blocked;
    return { output: `${node.id}-done` };
  });
  let filename;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    [filename] = await readdir(dir);
    if (filename) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const running = JSON.parse(await readFile(join(dir, filename), 'utf8'));
  assert.equal(running.status, 'running');
  await assert.rejects(acceptCompletedRun(dir, running.runId), /not completed/);
  release();
  await pending;
});

