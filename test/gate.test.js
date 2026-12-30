'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { headChecks, statusFingerprint, decorateMine } = require('../github');

const gate = (state = 'FAILURE', extra = {}) => ({ context: 'Validator gate', state, description: 'run /validator locally', targetUrl: 'https://github.com/o/r/pull/1', ...extra });
const suite = (status, conclusion = null, { workflow = 'CI', id = workflow, branch = null, at = '2026-12-21T10:00:00Z', event = 'pull_request' } = {}) =>
  ({ status, conclusion, branch: branch && { name: branch }, workflowRun: { event, createdAt: at, workflow: { id, name: workflow } } });
const commit = ({ rollup = 'FAILURE', statuses = [], suites = [], totalCount = suites.length } = {}) => ({
  statusCheckRollup: { state: rollup },
  status: { contexts: statuses },
  checkSuites: { totalCount, nodes: suites },
});

test('a failing gate alone leaves the CI green and is said apart', () => {
  const checks = headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'SUCCESS')] }));
  assert.equal(checks.ciState, 'SUCCESS');
  assert.deepEqual(checks.gate, { name: 'Validator gate', waiting: true, description: 'run /validator locally', url: 'https://github.com/o/r/pull/1' });
});

test('a real failure beside the gate still reads as a failing CI', () => {
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'FAILURE')] })).ciState, 'FAILURE');
  assert.equal(headChecks(commit({ statuses: [gate(), { context: 'qlty check', state: 'ERROR' }] })).ciState, 'FAILURE');
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'ACTION_REQUIRED')] })).ciState, 'FAILURE');
});

// The real case: forestadmin-server#9001, its "Build, Test and Deploy" cancelled by the
// run that replaced it two minutes later, and passed.
test('a cancelled run that a newer one of its workflow replaced is not a failure', () => {
  const suites = [
    suite('COMPLETED', 'CANCELLED', { workflow: 'Build, Test and Deploy', at: '2026-12-21T09:58:13Z' }),
    suite('COMPLETED', 'SUCCESS', { workflow: 'Build, Test and Deploy', at: '2026-12-21T10:00:55Z' }),
    suite('COMPLETED', 'CANCELLED', { workflow: 'Validator', at: '2026-12-21T10:31:09Z', event: 'pull_request_review_comment' }),
    suite('COMPLETED', 'SUCCESS', { workflow: 'Validator', at: '2026-12-21T10:31:09Z', event: 'pull_request_review' }),
  ];
  assert.equal(headChecks(commit({ statuses: [gate()], suites })).ciState, 'SUCCESS');
  assert.equal(headChecks(commit({ suites })).ciState, 'SUCCESS');
});

test('a cancelled run nothing replaced still fails, gate or not', () => {
  const suites = [
    suite('COMPLETED', 'SUCCESS', { at: '2026-12-21T09:00:00Z' }),
    suite('COMPLETED', 'CANCELLED', { at: '2026-12-21T10:00:00Z' }),
  ];
  assert.equal(headChecks(commit({ statuses: [gate()], suites })).ciState, 'FAILURE');
  assert.equal(headChecks(commit({ rollup: 'FAILURE', suites })).ciState, 'FAILURE');
});

// The real case: forestadmin#10677, sharing its head with forestadmin#10679, whose title
// lint failed twice and passed the next morning.
test('a failed run that a newer one of its workflow replaced is not a failure', () => {
  const lint = (conclusion, at, extra = {}) => suite('COMPLETED', conclusion, { workflow: 'Pull request name linter', at, ...extra });
  const failures = [lint('FAILURE', '2026-12-29T17:00:40Z'), lint('FAILURE', '2026-12-29T17:01:37Z')];
  const state = suites => headChecks(commit({ rollup: 'SUCCESS', suites })).ciState;

  assert.equal(state([...failures, lint('SUCCESS', '2026-12-30T08:36:38Z')]), 'SUCCESS');
  assert.equal(state([...failures, suite('IN_PROGRESS', null, { workflow: 'Pull request name linter', at: '2026-12-30T08:36:38Z' })]), 'PENDING');
});

test('a newer run that neither passed nor failed does not replace a failure', () => {
  for (const conclusion of ['SKIPPED', 'NEUTRAL', 'STALE', 'CANCELLED', 'ACTION_REQUIRED']) {
    const suites = [
      suite('COMPLETED', 'FAILURE', { at: '2026-12-29T17:00:00Z' }),
      suite('COMPLETED', conclusion, { at: '2026-12-29T18:00:00Z' }),
    ];
    assert.equal(headChecks(commit({ suites })).ciState, 'FAILURE', conclusion);
  }
});

test('a pass on another branch, or of a namesake workflow, does not replace a failure', () => {
  const failed = suite('COMPLETED', 'FAILURE', { at: '2026-12-29T17:00:00Z', branch: 'a' });
  const state = extra => headChecks(commit({ suites: [failed, suite('COMPLETED', 'SUCCESS', { at: '2026-12-29T18:00:00Z', branch: 'a', ...extra })] })).ciState;

  assert.equal(state({}), 'SUCCESS');
  assert.equal(state({ branch: 'b' }), 'FAILURE');
  assert.equal(state({ branch: null }), 'FAILURE');
  assert.equal(state({ id: 'other-file' }), 'FAILURE');
});

test('a failed run stands when nothing newer of its workflow and event got further', () => {
  const failed = suite('COMPLETED', 'FAILURE', { at: '2026-12-29T17:00:00Z' });
  const state = (...others) => headChecks(commit({ suites: [failed, ...others] })).ciState;

  assert.equal(state(suite('COMPLETED', 'SUCCESS', { at: '2026-12-29T16:00:00Z' })), 'FAILURE');
  assert.equal(state(suite('COMPLETED', 'SUCCESS', { at: '2026-12-29T18:00:00Z', workflow: 'Other' })), 'FAILURE');
  assert.equal(state(suite('COMPLETED', 'SUCCESS', { at: '2026-12-29T18:00:00Z', event: 'push' })), 'FAILURE');
  assert.equal(state(suite('COMPLETED', 'FAILURE', { at: '2026-12-29T17:00:00Z' })), 'FAILURE');
});

test('a workflow_run suite on the head counts, unlike after a merge', () => {
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'FAILURE', { event: 'workflow_run' })] })).ciState, 'FAILURE');
});

test('an app outside Actions that never fires is not a running check', () => {
  const idle = { status: 'QUEUED', conclusion: null, workflowRun: null };
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [idle, suite('COMPLETED', 'SUCCESS')] })).ciState, 'SUCCESS');
});

// The real case: Macroscope's "Correctness Check" on forestadmin-server#9001, its suite in
// progress while the rollup said PENDING.
test('an app outside Actions at work reads as running', () => {
  const working = { status: 'IN_PROGRESS', conclusion: null, workflowRun: null };
  assert.equal(headChecks(commit({ rollup: 'PENDING', suites: [working, suite('COMPLETED', 'SUCCESS')] })).ciState, 'PENDING');
});

test('checks still running beside the gate read as running', () => {
  assert.equal(headChecks(commit({ statuses: [gate()], suites: [suite('IN_PROGRESS')] })).ciState, 'PENDING');
});

test('a gate with nothing else to read leaves no CI state', () => {
  assert.equal(headChecks(commit({ statuses: [gate()] })).ciState, null);
});

test('past one page of suites, the rollup stands beside the gate', () => {
  const checks = headChecks(commit({ statuses: [gate()], suites: [suite('COMPLETED', 'SUCCESS')], totalCount: 120 }));
  assert.equal(checks.ciState, 'FAILURE');
  assert.equal(checks.gate.waiting, true);
});

test('a passed gate changes nothing, and with no suite data the rollup stands', () => {
  assert.deepEqual(headChecks(commit({ rollup: 'SUCCESS', statuses: [gate('SUCCESS')], suites: [suite('COMPLETED', 'SUCCESS')] })), { ciState: 'SUCCESS', gate: null });
  assert.deepEqual(headChecks({ statusCheckRollup: { state: 'FAILURE' } }), { ciState: 'FAILURE', gate: null });
});

test('a gate still running is not waiting on anyone yet', () => {
  assert.equal(headChecks(commit({ statuses: [gate('PENDING')] })).gate.waiting, false);
});

test('a gate in error is the gate broken, read as a failing CI', () => {
  assert.deepEqual(headChecks(commit({ statuses: [gate('ERROR')], suites: [suite('COMPLETED', 'SUCCESS')] })), { ciState: 'FAILURE', gate: null });
});

test('a gate link that is not https is dropped', () => {
  assert.equal(headChecks(commit({ statuses: [gate('FAILURE', { targetUrl: 'javascript:alert(1)' })] })).gate.url, null);
});

test('the CI finishing behind a failing gate moves the status fingerprint', () => {
  const node = suites => ({ merged: false, head: { nodes: [{ commit: commit({ statuses: [gate()], suites }) }] } });
  assert.notEqual(statusFingerprint(node([suite('IN_PROGRESS')])), statusFingerprint(node([suite('COMPLETED', 'SUCCESS')])));
});

test('an approved PR of mine that a gate still blocks is on my plate, not ready', () => {
  const pr = { merged: false, isDraft: false, reviewDecision: 'APPROVED', ciState: 'SUCCESS', mergeable: 'MERGEABLE', threads: [], reviews: [], requestedReviewers: [] };
  assert.equal(decorateMine(pr).bucket, 'ready');
  const gated = decorateMine({ ...pr, gate: { waiting: true } });
  assert.equal(gated.bucket, 'action');
  assert.deepEqual(gated.reasons, [{ kind: 'gate' }]);
  assert.equal(decorateMine({ ...pr, gate: { waiting: false } }).bucket, 'ready');
});
