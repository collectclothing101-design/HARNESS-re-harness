import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { validateManifest, type HarnessManifest } from './model.js';

export type ArtifactRecord = { name: string; uri: string; node: string };
export type NodeRunState = { status: 'pending' | 'running' | 'completed' | 'failed'; attempts: number; output?: string; error?: string; review?: 'approved' | 'rejected' };
export type WorkflowRunState = {
  kind: 'canonical-execution-state'; stateSchemaVersion: 1; revision: number; stateHash: string;
  runId: string; workflow: string; status: 'running' | 'completed' | 'failed';
  startedAt: string; updatedAt: string; requiredReviews: string[]; nodes: Record<string, NodeRunState>; artifacts: ArtifactRecord[];
};
export type WorkflowProjection = {
  kind: 'provider-projection'; provider: string;
  source: { runId: string; revision: number; stateHash: string };
  workflow: string; outcome: 'in-progress' | 'success' | 'failure';
  nodes: Record<string, NodeRunState>; artifacts: ArtifactRecord[];
};
export type NodeResult = { output?: string; artifacts?: Array<{ name: string; uri: string }> };
export type NodeHandler = (context: { manifest: HarnessManifest; workflow: HarnessManifest['workflows'][number]; node: HarnessManifest['workflows'][number]['nodes'][number]; agent: HarnessManifest['agents'][number] }) => Promise<NodeResult>;
export type RunnerOptions = { stateDirectory: string; retries?: number; review?: (context: { state: WorkflowRunState; node: HarnessManifest['workflows'][number]['nodes'][number]; result: NodeResult }) => Promise<boolean> };

function canonicalHash(state: WorkflowRunState): string {
  const { stateHash: _stateHash, ...payload } = state;
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function canonicalState(value: unknown, runId: string): WorkflowRunState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('canonical state must be an object');
  const state = value as Partial<WorkflowRunState>;
  if (state.kind !== 'canonical-execution-state' || state.stateSchemaVersion !== 1 || state.runId !== runId) throw new Error('canonical state identity mismatch');
  if (!Number.isInteger(state.revision) || (state.revision ?? 0) < 1 || typeof state.stateHash !== 'string' || !/^[a-f0-9]{64}$/.test(state.stateHash)) throw new Error('canonical state revision or hash is invalid');
  if (!['running', 'completed', 'failed'].includes(state.status ?? '') || !state.nodes || typeof state.nodes !== 'object' || Array.isArray(state.nodes)) throw new Error('canonical state structure is invalid');
  if (!Array.isArray(state.requiredReviews) || !Array.isArray(state.artifacts)) throw new Error('canonical state review or artifact data is invalid');
  return state as WorkflowRunState;
}

export function projectWorkflowState(state: WorkflowRunState, provider: string): WorkflowProjection {
  if (!provider.trim()) throw new Error('provider projection requires a provider name');
  if (state.kind !== 'canonical-execution-state' || canonicalHash(state) !== state.stateHash) throw new Error('cannot project invalid canonical state');
  return {
    kind: 'provider-projection', provider: provider.trim(),
    source: { runId: state.runId, revision: state.revision, stateHash: state.stateHash },
    workflow: state.workflow,
    outcome: state.status === 'completed' ? 'success' : state.status === 'failed' ? 'failure' : 'in-progress',
    nodes: structuredClone(state.nodes), artifacts: structuredClone(state.artifacts)
  };
}

export async function acceptCompletedRun(stateDirectory: string, runId: unknown, expectedRevision?: number): Promise<WorkflowRunState> {
  if (typeof runId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(runId)) throw new Error('canonical run id required');
  if (expectedRevision !== undefined && (!Number.isInteger(expectedRevision) || expectedRevision < 1)) throw new Error('expected canonical revision must be a positive integer');
  const state = canonicalState(JSON.parse(await readFile(join(stateDirectory, `${runId}.json`), 'utf8')), runId);
  if (expectedRevision !== undefined && state.revision !== expectedRevision) throw new Error(`stale canonical revision: expected ${expectedRevision}, found ${state.revision}`);
  if (canonicalHash(state) !== state.stateHash) throw new Error('canonical state integrity check failed');
  if (state.status !== 'completed') throw new Error(`canonical run is not completed: ${state.status}`);
  if (Object.values(state.nodes).some(node => node.status !== 'completed')) throw new Error('canonical run contains incomplete nodes');
  for (const nodeId of state.requiredReviews) if (state.nodes[nodeId]?.review !== 'approved') throw new Error(`canonical run lacks approved review: ${nodeId}`);
  return state;
}

function order(flow: HarnessManifest['workflows'][number]): HarnessManifest['workflows'][number]['nodes'] {
  const nodes = new Map(flow.nodes.map(node => [node.id, node]));
  const incoming = new Map(flow.nodes.map(node => [node.id, 0]));
  const outgoing = new Map(flow.nodes.map(node => [node.id, [] as string[]]));
  for (const edge of flow.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) throw new Error(`workflow edge references unknown node: ${edge.from} -> ${edge.to}`);
    incoming.set(edge.to, incoming.get(edge.to)! + 1);
    outgoing.get(edge.from)!.push(edge.to);
  }
  const queue = flow.nodes.filter(node => incoming.get(node.id) === 0);
  const result: typeof flow.nodes = [];
  while (queue.length) {
    const node = queue.shift()!; result.push(node);
    for (const next of outgoing.get(node.id)!) { incoming.set(next, incoming.get(next)! - 1); if (incoming.get(next) === 0) queue.push(nodes.get(next)!); }
  }
  if (result.length !== flow.nodes.length) throw new Error(`workflow ${flow.id} contains a cycle`);
  return result;
}

export class WorkflowRunner {
  constructor(private readonly options: RunnerOptions) {}

  private async persist(state: WorkflowRunState): Promise<void> {
    await mkdir(this.options.stateDirectory, { recursive: true });
    state.updatedAt = new Date().toISOString();
    state.revision += 1;
    state.stateHash = canonicalHash(state);
    const path = join(this.options.stateDirectory, `${state.runId}.json`);
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, path);
  }

  async run(input: HarnessManifest, workflowId: string, handler: NodeHandler): Promise<WorkflowRunState> {
    const manifest = validateManifest(input);
    const workflow = manifest.workflows.find(flow => flow.id === workflowId);
    if (!workflow) throw new Error(`unknown workflow: ${workflowId}`);
    const timestamp = new Date().toISOString();
    const state: WorkflowRunState = {
      kind: 'canonical-execution-state', stateSchemaVersion: 1, revision: 0, stateHash: '',
      runId: randomUUID(), workflow: workflow.id, status: 'running', startedAt: timestamp, updatedAt: timestamp,
      requiredReviews: [...workflow.reviewGates], nodes: Object.fromEntries(workflow.nodes.map(node => [node.id, { status: 'pending', attempts: 0 }])), artifacts: []
    };
    await this.persist(state);
    try {
      for (const node of order(workflow)) {
        const nodeState = state.nodes[node.id]!;
        const agent = manifest.agents.find(item => item.id === node.agent)!;
        let result: NodeResult | undefined;
        for (let attempt = 0; attempt <= (this.options.retries ?? 0); attempt++) {
          nodeState.status = 'running'; nodeState.attempts++; delete nodeState.error; await this.persist(state);
          try { result = await handler({ manifest, workflow, node, agent }); break; }
          catch (error) { nodeState.error = error instanceof Error ? error.message : String(error); if (attempt === (this.options.retries ?? 0)) throw error; }
        }
        result ??= {};
        if (result.output !== undefined) nodeState.output = result.output;
        for (const artifact of result.artifacts ?? []) state.artifacts.push({ ...artifact, node: node.id });
        if (workflow.reviewGates.includes(node.id)) {
          if (!this.options.review) throw new Error(`review callback required for gate: ${node.id}`);
          await this.persist(state);
          const approved = await this.options.review({ state, node, result });
          nodeState.review = approved ? 'approved' : 'rejected';
          if (!approved) throw new Error(`review gate rejected: ${node.id}`);
        }
        nodeState.status = 'completed'; await this.persist(state);
      }
      state.status = 'completed'; await this.persist(state); return state;
    } catch (error) {
      state.status = 'failed';
      const running = Object.values(state.nodes).find(node => node.status === 'running');
      if (running) { running.status = 'failed'; running.error = error instanceof Error ? error.message : String(error); }
      await this.persist(state); throw error;
    }
  }
}

