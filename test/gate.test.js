'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { headChecks, statusFingerprint } = require('../github');

const gate = (state = 'FAILURE', extra = {}) => ({ context: 'Validator gate', state, description: 'run /validator locally', targetUrl: 'https://github.com/o/r/pull/1', ...extra });
const suite = (status, conclusion = null) => ({ status, conclusion, workflowRun: { event: 'pull_request' }, checkRuns: { totalCount: 3 } });
const commit = ({ rollup = 'FAILURE', statuses = [], suites = [] } = {}) => ({
  statusCheckRollup: { state: rollup },
  status: { contexts: statuses },
  checkSuites: { nodes: suites },
});

test('a failing gate alone leaves the CI green and is said apart', () => {
  const checks = headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'SUCCESS'), suite('COMPLETED', 'CANCELLED')] }));
  assert.equal(checks.ciState, 'SUCCESS');
  assert.deepEqual(checks.gate, { name: 'Validator gate', waiting: true, description: 'run /validator locally', url: 'https://github.com/o/r/pull/1' });
});

test('a real failure beside the gate still reads as a failing CI', () => {
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'FAILURE')] })).ciState, 'FAILURE');
  assert.equal(headChecks(commit({ statuses: [gate(), { context: 'qlty check', state: 'ERROR' }] })).ciState, 'FAILURE');
});

test('checks still running beside the gate read as running', () => {
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('IN_PROGRESS')] })).ciState, 'PENDING');
});

test('a gate with nothing else to read leaves no CI state', () => {
  assert.equal(headChecks(commit({ statuses: [gate()] })).ciState, null);
});

test('a passed gate changes nothing, and the rollup stands', () => {
  assert.deepEqual(headChecks(commit({ rollup: 'SUCCESS', statuses: [gate('SUCCESS')] })), { ciState: 'SUCCESS', gate: null });
  assert.deepEqual(headChecks({ statusCheckRollup: { state: 'FAILURE' } }), { ciState: 'FAILURE', gate: null });
});

test('a gate still running is not waiting on anyone yet', () => {
  assert.equal(headChecks(commit({ statuses: [gate('PENDING')] })).gate.waiting, false);
});

test('a gate link that is not https is dropped', () => {
  assert.equal(headChecks(commit({ statuses: [gate('FAILURE', { targetUrl: 'javascript:alert(1)' })] })).gate.url, null);
});

test('the CI finishing behind a failing gate moves the status fingerprint', () => {
  const node = suites => ({ merged: false, head: { nodes: [{ commit: commit({ statuses: [gate()], suites }) }] } });
  assert.notEqual(statusFingerprint(node([suite('IN_PROGRESS')])), statusFingerprint(node([suite('COMPLETED', 'SUCCESS')])));
});
