// Omega owns the workflow. The worker persists its evidence and checkpoints.
import { spawn } from 'node:child_process';
import { createOmega, defineWorkflow, inputStep, outputStep, tool, toolStep } from '@future-agi/omega-core';

const runId = process.argv[2];
if (!/^run_[a-f0-9]{12}$/.test(runId || '')) throw new Error('Invalid run ID');
const execute = tool({
  name: 'execute_evolution_worker',
  description: 'Run the EVOLVE evolution worker for the selected durable run.',
  inputSchema: { type: 'object', properties: { runId: { type: 'string' } }, required: ['runId'], additionalProperties: false },
  async execute() {
    const child = spawn(process.env.EVOLVE_PYTHON || 'python3', ['-m', 'backend.evolve.worker', '--run-id', runId], {
      env: { ...process.env, EVOLVE_SUPERVISOR_PID: String(process.pid), EVOLVE_OMEGA_WORKFLOW: '1' },
      stdio: 'inherit',
    });
    return await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0) resolve({ runId, status: 'worker_exited' });
        else reject(new Error('Worker exited ' + (code ?? signal)));
      });
    });
  },
});
const workflow = defineWorkflow({
  id: 'evolve-worker-v1', name: 'EVOLVE worker', version: '1',
  steps: [inputStep(), toolStep('evolution', execute), outputStep('result')],
});
const result = await createOmega().runWorkflow(workflow, { runId });
if (result.status !== 'succeeded') {
  console.error('Omega workflow failed', result.output?.error || result.status);
  process.exitCode = 1;
}
