import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('dependency-free Python client negotiates, discovers, calls, rejects invalid input, and shuts down', () => {
  const result = spawnSync('python3', ['test/fixtures/python_stdio_client.py', 'dist/cli.js'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 10_000
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.negotiated, '2025-11-25');
  assert.equal(report.tools.includes('harness_validate'), true);
  assert.equal(report.resources.includes('harness://capabilities'), true);
  assert.equal(report.prompts.includes('harness_plan'), true);
  assert.equal(report.validCall, true);
  assert.equal(report.invalidCallRejected, true);
  assert.equal(report.shutdown, true);
});
