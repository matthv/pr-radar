'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  baseShape,
  decorateMine,
  decorateReview,
  lastActivity,
  contributorsOf,
  discussionThread,
  asksNothing,
  cleanExcerpt,
  isBot,
  byActionThenFreshness,
  shapeBoard,
  resolveClaimed,
} = require('../github');

const ME = 'me';
const DAY = 24 * 60 * 60 * 1000;
const ago = days => new Date(Date.now() - days * DAY).toISOString();

const user = (login, avatarUrl = `https://avatars/${login}`) => ({ __typename: 'User', login, avatarUrl });
const bot = login => ({ __typename: 'Bot', login });

// A minimal but complete GraphQL node: each test overrides only what it examines.
function node(overrides = {}) {
  return {
    id: 'PR_1',
    number: 1,
    title: 'a pull request',
    url: 'https://github.com/o/r/pull/1',
    state: 'OPEN',
    isDraft: false,
    createdAt: ago(10),
    updatedAt: ago(10),
    mergeable: 'MERGEABLE',
    merged: false,
    mergedAt: null,
    mergeCommit: null,
    reviewDecision: null,
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    author: user('author'),
    repository: { nameWithOwner: 'o/r' },
    labels: { nodes: [] },
    head: { nodes: [{ commit: { committedDate: ago(9), author: { user: user('author') }, statusCheckRollup: null } }] },
    recent: { nodes: [{ commit: { author: { user: user('author') } } }] },
    reviews: { nodes: [] },
    comments: { nodes: [] },
    reviewRequests: { nodes: [] },
    reviewThreads: { nodes: [] },
    ...overrides,
  };
}

const thread = ({ comments, isResolved = false, path = 'src/a.rb' }) => ({
  id: 'T_1',
  isResolved,
  isOutdated: false,
  path,
  line: 12,
  comments: {
    totalCount: comments.length,
    nodes: comments.map(([author, at]) => ({
      author: typeof author === 'string' ? user(author) : author,
      body: 'some remark',
      createdAt: at,
      url: 'https://github.com/o/r/pull/1#discussion_r1',
    })),
  },
});

const issueComment = ([author, at]) => ({
  author: typeof author === 'string' ? user(author) : author,
  createdAt: at,
  url: 'https://github.com/o/r/pull/1#issuecomment-1',
  body: 'a plain comment',
});

test('lastActivity ignores updatedAt, which GitHub moves for a label or a CI re-run', () => {
  // The real case: agent-ruby#259, no commit for 204 days, `updatedAt` at 2 days.
  const pr = node({
    createdAt: ago(204),
    updatedAt: ago(2),
    head: { nodes: [{ commit: { committedDate: ago(204), author: { user: user('author') }, statusCheckRollup: null } }] },
  });
  const days = (Date.now() - new Date(lastActivity(pr))) / DAY;
  assert.ok(days > 200, `attendu > 200 jours d'inactivité, obtenu ${days.toFixed(0)}`);
});

test('lastActivity ignores bot comments — a linter passing by does not wake a PR up', () => {
  const pr = node({
    createdAt: ago(100),
    head: { nodes: [{ commit: { committedDate: ago(100), author: { user: user('author') }, statusCheckRollup: null } }] },
    comments: { nodes: [issueComment([bot('qltysh'), ago(1)])] },
  });
  const days = (Date.now() - new Date(lastActivity(pr))) / DAY;
  assert.ok(days > 90, `attendu > 90 jours, obtenu ${days.toFixed(0)}`);
});

test('lastActivity counts a human comment', () => {
  const pr = node({ createdAt: ago(100), comments: { nodes: [issueComment(['someone', ago(1)])] } });
  const days = (Date.now() - new Date(lastActivity(pr))) / DAY;
  assert.ok(days < 2, `attendu < 2 jours, obtenu ${days.toFixed(0)}`);
});

test('a review comment left in the PR conversation becomes a thread', () => {
  const pr = node({
    comments: { nodes: [issueComment(['author', ago(5)]), issueComment([ME, ago(3)])] },
  });
  const discussion = discussionThread(pr, ME);

  assert.ok(discussion, 'un thread de discussion était attendu');
  assert.equal(discussion.path, null, 'une discussion n’a pas de fichier');
  assert.equal(discussion.author, 'author');
  assert.equal(discussion.iParticipated, true);
  assert.equal(discussion.lastByMe, true);
  assert.equal(discussion.commentCount, 2);
});

test('the discussion thread excludes bots', () => {
  const pr = node({ comments: { nodes: [issueComment([bot('qltysh'), ago(1)])] } });
  assert.equal(discussionThread(pr, ME), null);
});

// Observed on forest-rails#796: a reviewer wrote in the body of their review, I answered
// in the PR conversation seventeen minutes later, and the board showed both "1 to fix"
// and "1 awaiting a reply" — one exchange, counted twice.
test('answering in the conversation settles a remark left in a review body', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user('reviewer'), state: 'COMMENTED', submittedAt: ago(3), url: 'u', body: 'index and count still hold' },
      ],
    },
    comments: { nodes: [issueComment([ME, ago(2)])] },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 0, 'ma réponse a répondu à sa remarque');
  assert.equal(decorated.waitingOnThem.length, 1);
  assert.equal(decorated.bucket, 'waiting');
});

test('the discussion is one thread across both of its forms', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user('reviewer'), state: 'COMMENTED', submittedAt: ago(3), url: 'u', body: 'a remark' },
      ],
    },
    comments: { nodes: [issueComment([ME, ago(2)])] },
  });
  const threads = baseShape(pr, ME).threads;

  assert.equal(threads.length, 1);
  assert.equal(threads[0].commentCount, 2);
  // Named after the form the last word took, which is the one the excerpt shows.
  assert.equal(threads[0].channel, 'conversation');
});

test('reviewing: I spoke last, so I am waiting on the author', () => {
  const pr = node({ comments: { nodes: [issueComment([ME, ago(3)])] } });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingAuthor.length, 1);
  assert.equal(decorated.answeredToMe.length, 0);
  assert.equal(decorated.awaitingFix, true);
  assert.equal(decorated.bucket, 'waiting');
  assert.equal(decorated.needsAction, false);
});

test('reviewing: the author replied after me, so the ball is back in my court', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(3)]), issueComment(['author', ago(1)])] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.answeredToMe.length, 1);
  assert.equal(decorated.bucket, 'action');
  assert.ok(decorated.reasons.some(r => r.kind === 'answers'));
});

test('reviewing: one remark answered while another still waits on the author stays waiting', () => {
  const pr = node({
    reviewThreads: { nodes: [
      { ...thread({ comments: [[ME, ago(3)], ['author', ago(1)]] }), id: 'T_1' },
      { ...thread({ comments: [[ME, ago(3)]], path: 'src/b.rb' }), id: 'T_2' },
    ] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.answeredToMe.length, 1);
  assert.equal(decorated.awaitingAuthor.length, 1);
  assert.ok(!decorated.reasons.some(r => r.kind === 'answers'));
  assert.equal(decorated.bucket, 'waiting');
});

test('reviewing: asked again after my review, the PR is back on my plate with remarks still open', () => {
  const pr = node({
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'COMMENTED', body: '', submittedAt: ago(3), url: 'u' }] },
    reviewRequests: { nodes: [{ requestedReviewer: user(ME) }] },
    reviewThreads: { nodes: [
      { ...thread({ comments: [[ME, ago(3)], ['author', ago(1)]] }), id: 'T_1' },
      { ...thread({ comments: [[ME, ago(3)]], path: 'src/b.rb' }), id: 'T_2' },
    ] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, true);

  assert.equal(decorated.reRequested, true);
  assert.ok(decorated.reasons.some(r => r.kind === 're-requested'));
  assert.equal(decorated.bucket, 'action');
});

test('reviewing: a request I have not answered with a review yet is a first request, not a re-request', () => {
  const pr = node({ reviewRequests: { nodes: [{ requestedReviewer: user(ME) }] } });
  const decorated = decorateReview(baseShape(pr, ME), ME, true);

  assert.equal(decorated.reRequested, false);
  assert.ok(decorated.reasons.some(r => r.kind === 'to-review'));
});

// forestadmin#10041: three fresh remarks of mine, a push 3 minutes later, none of them
// answered. The author is working through them; the push is not their "your turn".
test('reviewing: a push while a remark of mine still waits on the author stays waiting', () => {
  const pr = node({
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'CHANGES_REQUESTED', body: '', submittedAt: ago(5), url: 'u' }] },
    reviewThreads: { nodes: [thread({ comments: [[ME, ago(5)]] })] },
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user('author') }, statusCheckRollup: null } }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.pushedSinceMyFeedback, true);
  assert.equal(decorated.reasons.some(r => r.kind === 'recheck'), false);
  assert.equal(decorated.bucket, 'waiting');
});

test('reviewing: commits pushed after my changes-requested, nothing left open, need a re-check', () => {
  const pr = node({
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'CHANGES_REQUESTED', body: '', submittedAt: ago(5), url: 'u' }] },
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user('author') }, statusCheckRollup: null } }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.pushedSinceMyFeedback, true);
  assert.ok(decorated.reasons.some(r => r.kind === 'recheck'));
});

// forestadmin-server#8561: three remarks of mine, answered by the author, resolved by me, then
// new commits. Nothing was left open and my verdict was only "commented", so the card sat in
// "nothing to report" while the PR still waited on my approval.
test('reviewing: my remarks answered and resolved, then new commits: a re-check, not nothing', () => {
  const remark = () => thread({ comments: [[ME, ago(0.5)], ['author', ago(0.3)]], isResolved: true });
  const pr = node({
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'COMMENTED', body: '', submittedAt: ago(0.5), url: 'u' }] },
    reviewThreads: { nodes: [remark(), remark(), remark()] },
    head: { nodes: [{ commit: { committedDate: ago(0.1), author: { user: user('author') }, statusCheckRollup: null } }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, true);

  assert.ok(decorated.reasons.some(r => r.kind === 'recheck'));
  assert.equal(decorated.bucket, 'action');
});

test('reviewing: a passing comment of mine, or an approval, does not ask for a re-check on a push', () => {
  const pushed = { nodes: [{ commit: { committedDate: ago(0.1), author: { user: user('author') }, statusCheckRollup: null } }] };

  const replied = node({
    reviewThreads: { nodes: [thread({ comments: [['author', ago(1)], [ME, ago(0.5)], ['author', ago(0.4)]], isResolved: true })] },
    head: pushed,
  });
  assert.equal(decorateReview(baseShape(replied, ME), ME, false).reasons.some(r => r.kind === 'recheck'), false);

  const approved = node({
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'APPROVED', body: '', submittedAt: ago(0.4), url: 'u' }] },
    reviewThreads: { nodes: [thread({ comments: [[ME, ago(0.5)], ['author', ago(0.45)]], isResolved: true })] },
    head: pushed,
  });
  assert.equal(decorateReview(baseShape(approved, ME), ME, false).reasons.some(r => r.kind === 'recheck'), false);
});

// The bug: `pushedSinceMyFeedback` only compared dates, never the commit author — a PR
// you had just fixed yourself asked you to re-read your own work.
test('reviewing: my own commits are never something for me to re-check', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(5)])] },
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: null } }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.pushedSinceMyFeedback, false);
  assert.equal(decorated.reasons.some(r => r.kind === 'recheck'), false);
});

// `reviewOwedByMe` is true for a formal GitHub review request or an assignee with none —
// decorateReview does not need to tell them apart, both mean the same thing is expected of
// me. Observed on agent-nodejs#1912, opened by an automated author with a human assignee
// and no reviewer ever requested.
test('reviewing: a review owed and not done is an action', () => {
  const pr = node();
  const decorated = decorateReview(baseShape(pr, ME), ME, true);

  assert.equal(decorated.iHaveReviewed, false);
  assert.ok(decorated.reasons.some(r => r.kind === 'to-review'));
  assert.equal(decorated.bucket, 'action');
});

// The channel the tool read nowhere: a review carrying its remarks in its own body, with
// no inline comment. Observed on forest-rails#801, which sat in "nothing to report".
test('reviewing: a commented review with a body awaits a fix', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user(ME), state: 'COMMENTED', submittedAt: ago(2), url: 'u', body: 'A few things before merge' },
      ],
    },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingAuthor.length, 1);
  assert.equal(decorated.awaitingFix, true);
  assert.equal(decorated.bucket, 'waiting');
  assert.equal(decorated.awaitingAuthor[0].channel, 'review');
  assert.match(decorated.awaitingAuthor[0].excerpt, /A few things before merge/);
});

test('reviewing: an approval body is not pending feedback', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user(ME), state: 'APPROVED', submittedAt: ago(2), url: 'u', body: 'LGTM, nice one' },
      ],
    },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingFix, false);
  assert.equal(decorated.bucket, 'idle');
});

const dismissed = (login, previousReviewState, body) => ({
  reviews: { nodes: [{ id: 'R_1', author: user(login), state: 'DISMISSED', submittedAt: ago(2), url: 'u', body }] },
  dismissals: { nodes: previousReviewState ? [{ previousReviewState, review: { id: 'R_1' } }] : [] },
});

// The real case: forestadmin#10603, approved with a body, dismissed by a push, then asked again.
test('mine: the body of a dismissed approval is not something to address', () => {
  const pr = node({
    author: user(ME),
    reviewDecision: 'REVIEW_REQUIRED',
    comments: { nodes: [{ author: user(ME), body: 'the blocking point is fixed', createdAt: ago(3), url: 'u' }] },
    ...dismissed('matthv', 'APPROVED', 'Retested end to end locally, all work.'),
    reviewRequests: { nodes: [{ requestedReviewer: user('matthv') }] },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 0);
  assert.equal(decorated.bucket, 'waiting');
});

test('mine: a dismissed approval does not settle its open inline thread', () => {
  const pr = node({
    author: user(ME),
    ...dismissed('matthv', 'APPROVED', 'One remark'),
    reviewThreads: { nodes: [thread({ comments: [['matthv', ago(2)]] })] },
  });

  assert.equal(decorateMine(baseShape(pr, ME)).bucket, 'action');
});

test('mine: a request in the body of a dismissed review is still something to address', () => {
  for (const previous of ['CHANGES_REQUESTED', null]) {
    const pr = node({ author: user(ME), ...dismissed('reviewer', previous, 'The migration must be reversible') });
    assert.equal(decorateMine(baseShape(pr, ME)).bucket, 'action', `previous state: ${previous}`);
  }
});

test('reviewing: a reply to my dismissed review calls me back, and without one it waits on the author', () => {
  for (const previous of ['CHANGES_REQUESTED', 'APPROVED']) {
    const review = dismissed(ME, previous, 'The migration must be reversible');
    const reply = { nodes: [{ author: user('author'), body: 'done, can you look again?', createdAt: ago(1), url: 'u' }] };
    assert.equal(decorateReview(baseShape(node({ ...review, comments: reply }), ME), ME, false).bucket, 'action', previous);
    assert.equal(decorateReview(baseShape(node(review), ME), ME, false).bucket, 'waiting', previous);
  }
});

test('mine: a reviewer who only wrote in the review body is something to address', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user('reviewer'), state: 'COMMENTED', submittedAt: ago(2), url: 'u', body: 'Two questions' },
      ],
    },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 1);
  assert.ok(decorated.reasons.some(r => r.kind === 'threads'));
  assert.equal(decorated.bucket, 'action');
});

test('reviewing: a bot review body is not feedback of mine', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: { __typename: 'Bot', login: 'macroscopeapp' }, state: 'COMMENTED', submittedAt: ago(2), url: 'u', body: 'scan complete' },
      ],
    },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingFix, false);
  assert.equal(decorated.bucket, 'idle');
});

// A PR I reviewed used to vanish the moment it merged, though it is what I talk about at
// the next standup. Its pending states have to go with the merge, or it would keep saying
// a reply was waiting for me on something closed.
test('reviewing: a merge settles everything that was pending', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(1),
    state: 'MERGED',
    reviews: {
      nodes: [
        { author: user(ME), state: 'CHANGES_REQUESTED', submittedAt: ago(4), url: 'u', body: '' },
      ],
    },
    reviewThreads: {
      nodes: [thread({ comments: [[ME, ago(4)]] })],
    },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, true);

  assert.equal(decorated.bucket, 'merged');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.awaitingFix, false);
  assert.equal(decorated.awaitingAuthor.length, 0);
  assert.deepEqual(decorated.reasons, []);
  // The verdict survives: "I approved it and it shipped" is the line worth having.
  assert.equal(decorated.myLatestVerdict, 'CHANGES_REQUESTED');
});

test('reviewing: a changes-requested with no inline comment still awaits a fix', () => {
  const pr = node({
    reviews: { nodes: [{ author: user(ME), state: 'CHANGES_REQUESTED', submittedAt: ago(4), url: 'u' }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.myLatestVerdict, 'CHANGES_REQUESTED');
  assert.equal(decorated.awaitingFix, true);
  assert.equal(decorated.bucket, 'waiting');
});

test('my PR: an unanswered remark is mine to address, my own reply is not', () => {
  const withRemark = node({ reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(2)]] })] } });
  const answered = node({
    reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(2)], [ME, ago(1)]] })] },
  });

  const a = decorateMine(baseShape(withRemark, ME));
  assert.equal(a.toFix.length, 1);
  assert.equal(a.bucket, 'action');

  const b = decorateMine(baseShape(answered, ME));
  assert.equal(b.toFix.length, 0);
  assert.equal(b.waitingOnThem.length, 1);
  assert.equal(b.bucket, 'waiting');
});

test('my PR: an unresolved qlty remark is not an open thread', () => {
  const pr = node({ reviewThreads: { nodes: [thread({ comments: [[bot('qltysh'), ago(2)]] })] } });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 0);
  assert.ok(!decorated.reasons.some(r => r.kind === 'threads'));
});

test('my PR: a reviewer asking for the fix under a qlty remark is still an open thread', () => {
  const pr = node({
    reviewThreads: { nodes: [thread({ comments: [[bot('qltysh'), ago(3)], ['reviewer', ago(2)]] })] },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 1);
  assert.ok(decorated.reasons.some(r => r.kind === 'threads'));
});

test('my PR: a resolved thread asks nothing', () => {
  const pr = node({
    reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(2)]], isResolved: true })] },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 0);
  assert.equal(decorated.needsAction, false);
  // Not settled either: with no approval, the PR is still blocked on a review.
  assert.equal(decorated.bucket, 'waiting');
});

test('my PR: failing CI and conflicts are actionable on their own', () => {
  const ci = decorateMine(baseShape(node({
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: { state: 'FAILURE' } } }] },
  }), ME));
  assert.ok(ci.reasons.some(r => r.kind === 'ci'));

  const conflicting = decorateMine(baseShape(node({ mergeable: 'CONFLICTING' }), ME));
  assert.ok(conflicting.reasons.some(r => r.kind === 'conflict'));

  // UNKNOWN means "GitHub has not finished computing", not "no conflict".
  const unknown = decorateMine(baseShape(node({ mergeable: 'UNKNOWN' }), ME));
  assert.equal(unknown.reasons.some(r => r.kind === 'conflict'), false);
});

test('my PR: changes requested carries who asked', () => {
  const pr = node({
    reviews: { nodes: [{ author: user('reviewer'), state: 'CHANGES_REQUESTED', submittedAt: ago(2), url: 'u' }] },
  });
  const reason = decorateMine(baseShape(pr, ME)).reasons.find(r => r.kind === 'changes-requested');

  assert.deepEqual(reason.authors, ['reviewer']);
});

test('my PR: asking the reviewer again hands their changes-requested back to them', () => {
  const pr = node({
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: { nodes: [{ author: user('reviewer'), state: 'CHANGES_REQUESTED', submittedAt: ago(2), url: 'u' }] },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: 'reviewer' } }] },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.reasons.some(r => r.kind === 'changes-requested'), false);
  assert.equal(decorated.bucket, 'waiting');
});

test('my PR: asking someone else again leaves a changes-requested on my plate', () => {
  const pr = node({
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: {
      nodes: [
        { author: user('reviewer'), state: 'CHANGES_REQUESTED', submittedAt: ago(2), url: 'u' },
        { author: user('other'), state: 'CHANGES_REQUESTED', submittedAt: ago(2), url: 'u' },
      ],
    },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: 'other' } }] },
  });
  const reason = decorateMine(baseShape(pr, ME)).reasons.find(r => r.kind === 'changes-requested');

  assert.deepEqual(reason.authors, ['reviewer']);
});

test('my PR: asking a team again leaves its member\'s changes-requested on my plate', () => {
  const pr = node({
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: { nodes: [{ author: user('x'), state: 'CHANGES_REQUESTED', submittedAt: ago(2), url: 'u' }] },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'Team', name: 'x' } }] },
  });
  const reason = decorateMine(baseShape(pr, ME)).reasons.find(r => r.kind === 'changes-requested');

  assert.deepEqual(reason.authors, ['x']);
});

test('a dismissed or superseded review does not count as the latest verdict', () => {
  const pr = node({
    reviews: {
      nodes: [
        { author: user('reviewer'), state: 'CHANGES_REQUESTED', submittedAt: ago(5), url: 'u' },
        { author: user('reviewer'), state: 'APPROVED', submittedAt: ago(1), url: 'u' },
      ],
    },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.reasons.some(r => r.kind === 'changes-requested'), false);
});

test('contributors list the author first, then commit authors in order', () => {
  const pr = node({
    author: user('author'),
    recent: {
      nodes: [
        { commit: { author: { user: user('author') } } },
        { commit: { author: { user: user(ME) } } },
        { commit: { author: { user: user(ME) } } },
      ],
    },
  });

  assert.deepEqual(contributorsOf(pr).map(p => p.login), ['author', ME]);
});

test('an unlinked commit author is skipped rather than shown as a hole', () => {
  const pr = node({ recent: { nodes: [{ commit: { author: { user: null } } }] } });
  assert.deepEqual(contributorsOf(pr).map(p => p.login), ['author']);
});

test('headCommitAuthor is what moves a taken-over PR to my column', () => {
  const pr = baseShape(node({
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: null } }] },
  }), ME);

  assert.equal(pr.author, 'author');
  assert.equal(pr.headCommitAuthor, ME);
});

test('bots are detected by type, not only by a login list', () => {
  assert.equal(isBot(bot('some-new-linter')), true);
  assert.equal(isBot({ __typename: 'User', login: 'dependabot' }), true);
  assert.equal(isBot({ __typename: 'User', login: 'someone[bot]' }), true);
  assert.equal(isBot(user('a-human')), false);
});

test('excerpts drop the HTML and escaped markdown that bots post', () => {
  const raw = 'Function with many parameters \\(count = 4\\)<i>[qlty]</i><a href="http://x">doc</a>';
  const { text: clean } = cleanExcerpt(raw);

  assert.equal(clean.includes('<'), false);
  assert.equal(clean.includes('\\('), false);
  assert.ok(clean.includes('(count = 4)'));
});

// The bug: a reply was compared against my last comment *in that thread* only, so an
// approval — a reviewer's terminal act — could not close anything out.
test('reviewing: approving settles the replies that came before it', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(3)]), issueComment(['author', ago(2)])] },
    reviews: { nodes: [{ author: user(ME), state: 'APPROVED', submittedAt: ago(1), url: 'u' }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.answeredToMe.length, 0, 'the reply predates my approval');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'idle');
});

test('reviewing: a reply after my approval calls me back', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(3)]), issueComment(['author', ago(1)])] },
    reviews: { nodes: [{ author: user(ME), state: 'APPROVED', submittedAt: ago(2), url: 'u' }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.answeredToMe.length, 1);
  assert.equal(decorated.bucket, 'action');
});

test('my PR: a freshly opened one is waiting on the reviewers, not settled', () => {
  const pr = node({ author: user(ME), reviewDecision: 'REVIEW_REQUIRED' });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.needsAction, false, 'it asks nothing of me');
  assert.equal(decorated.awaitingReview, true);
  assert.equal(decorated.bucket, 'waiting');
});

test('my PR: a draft waits on no one', () => {
  const draft = decorateMine(baseShape(node({ isDraft: true, reviewDecision: 'REVIEW_REQUIRED' }), ME));
  assert.equal(draft.awaitingReview, false);
  assert.equal(draft.bucket, 'idle');

  const approvedDraft = decorateMine(baseShape(node({ isDraft: true, reviewDecision: 'APPROVED' }), ME));
  assert.equal(approvedDraft.bucket, 'idle', 'a draft is not ready to merge, approved or not');
});

// Observed 2026-10-01 on forestadmin#9997 and agent-ruby#398: approved, CI green, sitting
// in "nothing to report", green, below the merged group — read as already done.
const mineWith = overrides => decorateMine(baseShape(node({ author: user(ME), reviewDecision: 'APPROVED', ...overrides }), ME));
const headCi = state => ({ nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: { state } } }] });

test('my PR: approved with nothing left open is ready to merge, not an action to fix', () => {
  const ready = mineWith({ head: headCi('SUCCESS') });
  assert.equal(ready.bucket, 'ready');
  assert.equal(ready.needsAction, false, 'the "to fix" counter keeps its meaning');
  assert.equal(ready.awaitingReview, false);

  assert.equal(mineWith({ head: headCi('PENDING') }).bucket, 'ready', 'a CI still running says so in its own pill');
});

test('my PR: approved but blocked is an action, never ready', () => {
  const failing = mineWith({ head: headCi('FAILURE') });
  assert.equal(failing.bucket, 'action');
  assert.deepEqual(failing.reasons.map(r => r.kind), ['ci']);

  assert.equal(mineWith({ mergeable: 'CONFLICTING' }).bucket, 'action');

  const toFix = mineWith({ reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(1)]] })] } });
  assert.equal(toFix.bucket, 'action');
});

// Observed on forestadmin-server#8565: approved, CI green, held in "waiting" by a reply of
// mine the reviewer had no reason to answer. The approval is the answer.
test('my PR: approved, a reply of mine still open does not hold it back from ready', () => {
  const inline = mineWith({ reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(2)], [ME, ago(1)]] })] } });
  assert.equal(inline.bucket, 'ready');

  const approval = { author: user('hercemer42'), state: 'APPROVED', submittedAt: ago(0.5), url: 'u', body: '' };
  const conversation = mineWith({
    comments: { nodes: [issueComment([ME, ago(3)]), issueComment(['hercemer42', ago(2)]), issueComment([ME, ago(1)])] },
    reviews: { nodes: [approval] },
  });
  assert.equal(conversation.waitingOnThem.length, 0, 'the exchange the approval closed is gone');
  assert.equal(conversation.bucket, 'ready');
});

test('my PR: a repo with no review policy still counts as awaiting review', () => {
  const decorated = decorateMine(baseShape(node({ reviewDecision: null }), ME));
  assert.equal(decorated.bucket, 'waiting');
});

// Same principle as the reply case, on the other side of the thread: approving after
// asking a question means I decided it was fine.
test('reviewing: approving settles my own open question', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(3)])] },
    reviews: { nodes: [{ author: user(ME), state: 'APPROVED', submittedAt: ago(1), url: 'u' }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingAuthor.length, 0, 'my question predates my approval');
  assert.equal(decorated.awaitingFix, false);
  // The green class is applied in the browser from exactly this pair, because the
  // "hide bots" filter can shift the bucket there.
  assert.equal(decorated.bucket, 'idle');
  assert.equal(decorated.myLatestVerdict, 'APPROVED');
});

test('reviewing: a question asked after approving still awaits an answer', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(1)])] },
    reviews: { nodes: [{ author: user(ME), state: 'APPROVED', submittedAt: ago(3), url: 'u' }] },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.awaitingAuthor.length, 1);
  assert.equal(decorated.bucket, 'waiting');
});

test('reviewing: a changes-requested still awaits a fix, approval or not', () => {
  const pr = node({
    comments: { nodes: [issueComment([ME, ago(3)])] },
    reviews: {
      nodes: [
        { author: user(ME), state: 'APPROVED', submittedAt: ago(2), url: 'u' },
        { author: user(ME), state: 'CHANGES_REQUESTED', submittedAt: ago(1), url: 'u' },
      ],
    },
  });
  const decorated = decorateReview(baseShape(pr, ME), ME, false);

  assert.equal(decorated.myLatestVerdict, 'CHANGES_REQUESTED');
  assert.equal(decorated.awaitingFix, true);
  assert.equal(decorated.bucket, 'waiting');
});

test('my PR: once merged, only the release pipeline can still ask anything', () => {
  // Head CI, conflicts and open threads are all about getting it merged.
  const base = {
    merged: true,
    mergedAt: ago(0.1),
    mergeable: 'CONFLICTING',
    reviewThreads: { nodes: [thread({ comments: [['reviewer', ago(2)]] })] },
    head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: { state: 'FAILURE' } } }] },
  };

  const green = decorateMine(baseShape(node({ ...base, mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } } }), ME));
  assert.equal(green.needsAction, false, 'a published release asks nothing');
  assert.equal(green.bucket, 'merged');
  assert.equal(green.awaitingReview, false, 'a merged PR waits on no reviewer');

  const red = decorateMine(baseShape(node({ ...base, mergeCommit: { oid: 'x', statusCheckRollup: { state: 'FAILURE' } } }), ME));
  assert.equal(red.needsAction, true);
  assert.equal(red.bucket, 'action');
  assert.deepEqual(red.reasons.map(r => r.kind), ['merge-pipeline']);
});

test('my PR: a running release keeps it watched without demanding anything', () => {
  const pr = node({ merged: true, mergedAt: ago(0.1), mergeCommit: { oid: 'x', statusCheckRollup: { state: 'PENDING' } } });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.mergePipeline, 'PENDING');
  assert.equal(decorated.pipelineOutcome, 'running');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'merged');
});

// Observed on agent-nodejs#1918: "LLM Integration Tests" is a continue-on-error job, so the
// GitHub Actions check suite still concludes SUCCESS (its release job ran and published)
// even though that one CheckRun's own conclusion is FAILURE. The coarse rollup does not
// know about continue-on-error and reports FAILURE for the whole commit regardless — a
// published release worn red. Suites with no check runs at all (an app that only listens
// for pull_request events, never firing on this push) are not a signal either way.
test('a continue-on-error job inside a passing suite does not fail the release', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(0.1),
    mergeCommit: {
      oid: 'x',
      statusCheckRollup: { state: 'FAILURE' },
      checkSuites: {
        nodes: [
          { status: 'QUEUED', conclusion: null, checkRuns: { totalCount: 0 } },
          {
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            checkRuns: { totalCount: 30 },
          },
        ],
      },
    },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.pipelineOutcome, 'done');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'merged');
});

test('a check suite that actually failed still fails the release', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(0.1),
    mergeCommit: {
      oid: 'x',
      statusCheckRollup: { state: 'FAILURE' },
      checkSuites: {
        nodes: [{ status: 'COMPLETED', conclusion: 'FAILURE', checkRuns: { totalCount: 5 } }],
      },
    },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.pipelineOutcome, 'failed');
  assert.equal(decorated.needsAction, true);
  assert.deepEqual(decorated.reasons.map(r => r.kind), ['merge-pipeline']);
});

// Observed on forest-rails#796 and #795: merged into a stacked feature branch with no CI
// configured on push, so the merge commit's rollup is null — not PENDING, not a transient
// gap before the real answer, but permanently absent. Folding that into "running" left
// the card breathing amber forever, promising a decision that was never coming.
test('a merge with no CI signal at all settles, rather than breathing forever', () => {
  const pr = node({ merged: true, mergedAt: ago(0.1), mergeCommit: { oid: 'x', statusCheckRollup: null } });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.mergePipeline, null);
  assert.equal(decorated.pipelineOutcome, 'none');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'merged');
});

test('within the merged group, a genuinely running release still outranks one with no CI signal', () => {
  const running = decorateMine(baseShape(node({
    merged: true, mergedAt: ago(2), lastActivityAt: ago(2),
    mergeCommit: { oid: 'a', statusCheckRollup: { state: 'PENDING' } },
    head: { nodes: [{ commit: { committedDate: ago(2), author: { user: user(ME) }, statusCheckRollup: null } }] },
  }), ME));

  const noSignal = decorateMine(baseShape(node({
    merged: true, mergedAt: ago(0.1),
    mergeCommit: { oid: 'b', statusCheckRollup: null },
    head: { nodes: [{ commit: { committedDate: ago(0.1), author: { user: user(ME) }, statusCheckRollup: null } }] },
  }), ME));

  // Both are equally "finished" for sorting purposes, so freshness decides between them —
  // the running one is older but still not settled, hence first.
  const sorted = [noSignal, running].sort(byActionThenFreshness);
  assert.equal(sorted[0].pipelineOutcome, 'running', 'the genuinely running one comes first');
});

// Observed on forest-rails#795 and #803: a chain of PRs stacked on `optim-rbac-capabilities`
// rather than main. A green, settled-looking merge commit does not mean the code shipped —
// only a merge into the repo's own default branch does.
test('a merge into a stacked feature branch names its target', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(0.1),
    baseRefName: 'feature/optim-rbac-capabilities',
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
    repository: { nameWithOwner: 'o/r', defaultBranchRef: { name: 'main' } },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.mergeTarget, 'feature/optim-rbac-capabilities');
});

test('a merge into the repo\'s own default branch names no target', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(0.1),
    baseRefName: 'main',
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
    repository: { nameWithOwner: 'o/r', defaultBranchRef: { name: 'main' } },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.mergeTarget, null);
});

test('a PR still open names no merge target either', () => {
  const pr = node({
    baseRefName: 'feature/optim-rbac-capabilities',
    repository: { nameWithOwner: 'o/r', defaultBranchRef: { name: 'main' } },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.mergeTarget, null, 'not merged yet, nothing to name');
});

// Observed on forest-rails#803: its own checks genuinely succeeded, and the repo had
// published a release since — but that release was cut from main, which this merge had
// not reached. Correlating the two would have worn a real version tag for code nowhere
// near it.
test('a release published since is not credited to a merge stacked on a feature branch', () => {
  const pr = node({
    merged: true,
    mergedAt: ago(1),
    baseRefName: 'feature/prd-1083',
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
    repository: {
      nameWithOwner: 'o/r',
      defaultBranchRef: { name: 'main' },
      latestRelease: { tagName: 'v9.21.0', url: 'u', publishedAt: ago(0.5) },
    },
  });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.pipelineOutcome, 'done', 'the commit\'s own checks did pass');
  assert.equal(decorated.release, null, 'but the release belongs to main, not to this');
  assert.equal(decorated.mergeTarget, 'feature/prd-1083');
});

// Four merges of forestadmin each wore the repo's newest tag, though each shipped in its
// own version: semantic-release's comment on the PR says which one, as on #10169.
test('a merged PR wears the version its release comment names, not the repo\'s newest', () => {
  const merged = comments => decorateMine(baseShape(node({
    merged: true,
    mergedAt: ago(2),
    baseRefName: 'main',
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
    repository: {
      nameWithOwner: 'ForestAdmin/forestadmin',
      defaultBranchRef: { name: 'main' },
      latestRelease: { tagName: 'v2.1297.0', url: 'latest', publishedAt: ago(0.1) },
    },
    comments: { nodes: comments },
  }), ME));

  const announced = merged([{
    author: bot('forest-bot'),
    createdAt: ago(1.9),
    url: 'c',
    body: ':tada: This PR is included in version 2.1295.1 :tada:\n\nThe release is available on [GitHub release](https://github.com/ForestAdmin/forestadmin/releases/tag/v2.1295.1)\n\nYour **[semantic-release](https://github.com/semantic-release/semantic-release)** bot :package::rocket:',
  }]).release;
  assert.equal(announced.tag, 'v2.1295.1');
  assert.equal(announced.url, 'https://github.com/ForestAdmin/forestadmin/releases/tag/v2.1295.1');
  assert.equal(announced.exact, true);

  const guessed = merged([]).release;
  assert.equal(guessed.tag, 'v2.1297.0', 'no comment: the latest release since the merge, as before');
  assert.equal(guessed.exact, false);
});

const releaseComment = (version, url, createdAt) => ({
  author: bot('forest-bot'),
  createdAt,
  url: 'c',
  body: `:tada: This PR is included in version ${version} :tada:\n\nThe release is available on [GitHub release](${url})`,
});

const mergedWithComments = (comments, overrides = {}) => decorateMine(baseShape(node({
  merged: true,
  mergedAt: ago(2),
  baseRefName: 'main',
  mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
  repository: { nameWithOwner: 'o/r', defaultBranchRef: { name: 'main' } },
  comments: { nodes: comments },
  ...overrides,
}), ME));

test('a prerelease then its stable version: the newest release comment wins', () => {
  const { release } = mergedWithComments([
    releaseComment('1.2.0-beta.1', 'https://github.com/o/r/releases/tag/v1.2.0-beta.1', ago(1.9)),
    releaseComment('1.2.0', 'https://github.com/o/r/releases/tag/v1.2.0', ago(1)),
  ]);
  assert.equal(release.tag, 'v1.2.0');
});

test('a malformed tag in a release comment is kept raw, not thrown', () => {
  const { release } = mergedWithComments([
    releaseComment('1.2.0', 'https://github.com/o/r/releases/tag/v1.2.0%E0%A4%A', ago(1)),
  ]);
  assert.equal(release.tag, 'v1.2.0%E0%A4%A');
});

test('a release comment pointing at another repo is not taken as this PR\'s version', () => {
  const { release } = mergedWithComments([
    releaseComment('9.0.0', 'https://github.com/other/repo/releases/tag/v9.0.0', ago(1)),
  ]);
  assert.equal(release, null);
});

// forestadmin-server#8565 again, with semantic-release having commented before a later job
// failed: main shipping afterwards still settles it.
test('a release after the failure settles the card even when the bot had already commented', () => {
  const decorated = mergedWithComments(
    [releaseComment('1.0.0', 'https://github.com/o/r/releases/tag/v1.0.0', ago(1.9))],
    {
      author: user(ME),
      repository: {
        nameWithOwner: 'o/r',
        defaultBranchRef: { name: 'main' },
        latestRelease: { tagName: 'v1.0.1', url: 'u', publishedAt: ago(0.5) },
      },
      mergeCommit: { oid: 'x', statusCheckRollup: { state: 'FAILURE' }, checkSuites: { nodes: [
        suite('push', 'Deploy', 'FAILURE', { updatedAt: ago(1) }),
      ] } },
    },
  );
  assert.equal(decorated.pipelineOutcome, 'done');
  assert.equal(decorated.release.tag, 'v1.0.0', 'the badge still names the version that carried it');
});

test('a merge I took over is mine to watch, by the board\'s own notion of ownership', () => {
  const takenOver = baseShape(node({
    author: user('someone'),
    merged: true,
    mergedAt: ago(0.1),
    head: { nodes: [{ commit: { committedDate: ago(0.2), author: { user: user(ME) }, statusCheckRollup: null } }] },
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'SUCCESS' } },
  }), ME);

  assert.notEqual(takenOver.author, ME);
  assert.equal(takenOver.headCommitAuthor, ME, 'the head commit is what makes it mine');
});

// This once asserted the opposite: that decorateReview would claim a reply was waiting on
// a closed PR, which is why other people's merges were kept off the board entirely. The
// review side understands a merge now, so they can be shown — and a PR I reviewed is what
// I talk about at the next standup.
test('a merge by someone else is settled, not a reply waiting for me', () => {
  const theirs = baseShape(node({
    author: user('someone'),
    merged: true,
    mergedAt: ago(0.1),
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'FAILURE' } },
    comments: { nodes: [issueComment([ME, ago(3)]), issueComment(['someone', ago(1)])] },
  }), ME);

  assert.equal(theirs.merged, true);
  assert.notEqual(theirs.author, ME, 'the fixture is authored by someone else');

  const decorated = decorateReview(theirs, ME, false);
  assert.equal(decorated.answeredToMe.length, 0, 'the merge settled it');
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'merged');
});

test('within the merged group, a running release outranks a landed one', () => {
  // Freshness alone would not guarantee it: a pipeline that finished fast can be more
  // recent than one still in flight.
  const running = decorateMine(baseShape(node({
    merged: true, mergedAt: ago(2), lastActivityAt: ago(2),
    mergeCommit: { oid: 'a', statusCheckRollup: { state: 'PENDING' } },
    head: { nodes: [{ commit: { committedDate: ago(2), author: { user: user(ME) }, statusCheckRollup: null } }] },
  }), ME));

  const landed = decorateMine(baseShape(node({
    merged: true, mergedAt: ago(0.1),
    mergeCommit: { oid: 'b', statusCheckRollup: { state: 'SUCCESS' } },
    head: { nodes: [{ commit: { committedDate: ago(0.1), author: { user: user(ME) }, statusCheckRollup: null } }] },
  }), ME));

  const sorted = [landed, running].sort(byActionThenFreshness);
  assert.equal(sorted[0].mergePipeline, 'PENDING', 'the running one comes first');
});

test('a truncated excerpt says so, and does not cut mid-word', () => {
  const { text, truncated } = cleanExcerpt(`${'word '.repeat(200)}end`);

  assert.equal(truncated, true);
  assert.ok(text.endsWith('…'), 'the ellipsis is what tells a summary from a bug');
  assert.ok(text.length <= 321, `expected at most 321 chars, got ${text.length}`);
  assert.equal(/\s…$/.test(text), false, 'no dangling space before the ellipsis');
  assert.equal(text.replace('…', '').endsWith('word'), true, 'cut on a word boundary');
});

test('an excerpt that fits is left exactly as it is', () => {
  const short = 'A short remark about a field.';
  assert.deepEqual(cleanExcerpt(short), { text: short, truncated: false });
});

// Observed on agent-ruby#398: a reviewer's "Spec (PRD-1404): conforms." sat in "to fix"
// for a day. A verdict asks for nothing; the rule only knew a body was there.
const CONFORMS = '**Spec (`PRD-1404`)**: conforms. An unknown id and a `can?` denial both reload the users under one 60 s throttle per process, and the four required test cases are present.';
const CONTRADICTS = '**Spec (PRD-1271)**: the Editor permission gate contradicts the validated behaviour doc, which Brice confirmed on 2026-09-29, inline. Everything else conforms.';

test('asksNothing: a verdict with no request in it, code spans dropped first', () => {
  assert.equal(asksNothing(CONFORMS), true, 'the `can?` method name is not a question');
  assert.equal(asksNothing('LGTM'), true);
  assert.equal(asksNothing('Looks good to me, nothing to add.'), true);
});

test('asksNothing: anything that reads as a request, or carries no verdict, stays pending', () => {
  assert.equal(asksNothing(CONTRADICTS), false, '"contradicts" is a finding, whatever follows');
  assert.equal(asksNothing('Looks good, but should we keep the old route?'), false);
  assert.equal(asksNothing('A few things before merge'), false, 'no verdict at all: pending as before');
  assert.equal(asksNothing(''), false);
});

const commented = (login, body, at, extra = {}) => ({
  author: user(login), state: 'COMMENTED', submittedAt: at, url: 'u', body, ...extra,
});

test('my PR: a commented review that only says "conforms" is not something to fix', () => {
  const pr = node({ author: user(ME), reviews: { nodes: [commented('Scra3', CONFORMS, ago(1))] } });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 0);
  assert.equal(decorated.reasons.some(r => r.kind === 'threads'), false);
});

test('my PR: a commented review that flags a contradiction is still something to fix', () => {
  const pr = node({ author: user(ME), reviews: { nodes: [commented('Scra3', CONTRADICTS, ago(1))] } });
  const decorated = decorateMine(baseShape(pr, ME));

  assert.equal(decorated.toFix.length, 1);
  assert.deepEqual(decorated.reasons.map(r => r.kind), ['threads']);
});

// The other half of agent-ruby#398: the review also had one inline thread, answered and
// resolved — the body was still counted, since it could only be answered at PR level.
function reviewWithInlineThread({ myReplyAt, replier = ME }) {
  const inline = thread({ comments: [['Scra3', ago(2)], ...(myReplyAt ? [[replier, myReplyAt]] : [])], isResolved: Boolean(myReplyAt) });
  inline.comments.nodes[0].pullRequestReview = { id: 'PRR_1' };
  return node({
    author: user(ME),
    reviews: { nodes: [commented('Scra3', 'Please also double-check the gate below.', ago(2), { id: 'PRR_1' })] },
    reviewThreads: { nodes: [inline] },
  });
}

test('my PR: a review body is answered by my reply in one of its own inline threads', () => {
  const decorated = decorateMine(baseShape(reviewWithInlineThread({ myReplyAt: ago(1) }), ME));

  assert.equal(decorated.threads.some(t => t.channel === 'review'), false, 'the body is settled');
  assert.equal(decorated.toFix.length, 0);
  assert.equal(decorated.needsAction, false);
});

test('my PR: a reply that predates the review, or someone else\'s reply, does not settle the body', () => {
  const before = decorateMine(baseShape(reviewWithInlineThread({ myReplyAt: ago(3) }), ME));
  assert.equal(before.threads.some(t => t.channel === 'review'), true);

  const theirs = decorateMine(baseShape(reviewWithInlineThread({ myReplyAt: ago(1), replier: 'someone' }), ME));
  assert.equal(theirs.threads.some(t => t.channel === 'review'), true);
});

// Observed on forestadmin-server#8542: the deploy passed, but "Notify CI Failure on Main"
// — a workflow_run reaction, broken for a year — failed beside it, and the card wore red.
const suite = (event, name, conclusion, extra = {}) => ({
  status: 'COMPLETED',
  conclusion,
  checkRuns: { totalCount: 3 },
  workflowRun: { event, url: `https://github.com/o/r/actions/runs/${name.length}`, workflow: { name } },
  ...extra,
});
const mergedWith = suites => node({
  merged: true,
  mergedAt: ago(0.1),
  mergeCommit: { oid: 'x', statusCheckRollup: { state: 'FAILURE' }, checkSuites: { nodes: suites } },
});

test('a workflow reacting to another one is not this commit\'s pipeline', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    suite('push', 'Build, Test and Deploy', 'SUCCESS'),
    suite('workflow_run', 'Notify CI Failure on Main', 'FAILURE'),
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'done');
  assert.equal(decorated.pipelineFailure, null);
  assert.equal(decorated.needsAction, false);
  assert.equal(decorated.bucket, 'merged');
});

test('a cron landing on the branch tip is not this commit\'s pipeline either', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    suite('push', 'Build, Test and Deploy', 'SUCCESS'),
    suite('schedule', 'Nightly audit', 'FAILURE'),
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'done');
});

test('the deploy itself failing is named, and linked', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    suite('push', 'Build, Test and Deploy', 'FAILURE'),
    suite('workflow_run', 'Notify CI Failure on Main', 'SUCCESS'),
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'failed');
  assert.deepEqual(decorated.pipelineFailure, {
    workflow: 'Build, Test and Deploy',
    url: 'https://github.com/o/r/actions/runs/22',
  });
  assert.deepEqual(decorated.reasons.map(r => r.kind), ['merge-pipeline']);
});

// The real case: forestadmin#10679, its title lint failed then passed on the same commit.
test('a failed run that a newer one of its workflow replaced does not fail the release', () => {
  const lint = (conclusion, createdAt, branch = null) => suite('pull_request', 'Pull request name linter', conclusion, {
    branch: branch && { name: branch },
    workflowRun: { event: 'pull_request', url: 'https://github.com/o/r/actions/runs/1', createdAt, workflow: { id: 'lint', name: 'Pull request name linter' } },
  });
  const outcome = suites => decorateMine(baseShape(mergedWith(suites), ME)).pipelineOutcome;

  assert.equal(outcome([lint('FAILURE', '2026-12-29T17:00:40Z'), lint('SUCCESS', '2026-12-30T08:23:46Z')]), 'done');
  assert.equal(outcome([lint('SUCCESS', '2026-12-29T17:00:40Z'), lint('FAILURE', '2026-12-30T08:23:46Z')]), 'failed');
  assert.equal(outcome([lint('FAILURE', '2026-12-29T17:00:40Z'), lint('ACTION_REQUIRED', '2026-12-30T08:23:46Z')]), 'failed');
  assert.equal(outcome([lint('FAILURE', '2026-12-29T17:00:40Z', 'main'), lint('SUCCESS', '2026-12-30T08:23:46Z')]), 'failed');
});

test('a failed suite with no workflow run still counts, unnamed', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    { status: 'COMPLETED', conclusion: 'FAILURE', checkRuns: { totalCount: 5 } },
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'failed');
  assert.equal(decorated.pipelineFailure, null);
});

// Observed on forestadmin-server#8534, two minutes after its merge: the deploy's suite was
// queued with no job yet, and was taken for an app that never fires — the card went green.
test('an Actions workflow queued with no job yet is running, not absent', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    { status: 'QUEUED', conclusion: null, checkRuns: { totalCount: 0 } },
    suite('push', 'Build, Test and Deploy', null, { status: 'QUEUED', checkRuns: { totalCount: 0 } }),
    suite('workflow_run', 'Notify CI Failure on Main', 'SKIPPED'),
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'running');
});

test('an app that never fires on a push — queued, no job, no workflow run — is still ignored', () => {
  const decorated = decorateMine(baseShape(mergedWith([
    { status: 'QUEUED', conclusion: null, checkRuns: { totalCount: 0 } },
    suite('push', 'Build, Test and Deploy', 'SUCCESS'),
  ]), ME));

  assert.equal(decorated.pipelineOutcome, 'done');
});

test('baseShape: the ticket comes from the title, then the branch, else none', () => {
  assert.equal(baseShape(node({ title: 'feat(inbox): PRD-812 show the status' }), ME).ticket, 'PRD-812');
  assert.equal(baseShape(node({ headRefName: 'feature/prd-1184-frontend-inbox' }), ME).ticket, 'PRD-1184');
  assert.equal(
    baseShape(node({ title: 'fix: [PRD-1404] keep it', headRefName: 'feature/prd-1184-x' }), ME).ticket,
    'PRD-1404',
  );
  assert.equal(baseShape(node(), ME).ticket, null);
});

// Observed on forestadmin#10019: the reviewer closed the exchange with a PR comment, then
// approved two minutes later. A PR comment cannot be resolved, so the card stayed "to fix".
test('my PR: a reviewer approving after their own PR comment settles it', () => {
  const approval = { author: user('hercemer42'), state: 'APPROVED', submittedAt: ago(1), url: 'u', body: '' };
  const settled = mineWith({
    head: headCi('SUCCESS'),
    comments: { nodes: [issueComment(['hercemer42', ago(1.01)])] },
    reviews: { nodes: [approval] },
  });
  assert.equal(settled.toFix.length, 0);
  assert.equal(settled.bucket, 'ready');

  const after = mineWith({ comments: { nodes: [issueComment(['hercemer42', ago(0.5)])] }, reviews: { nodes: [approval] } });
  assert.equal(after.toFix.length, 1, 'a remark posted after the approval still asks something');

  const someoneElse = mineWith({ comments: { nodes: [issueComment(['Scra3', ago(1.01)])] }, reviews: { nodes: [approval] } });
  assert.equal(someoneElse.toFix.length, 1, 'only the approver’s own remarks are answered by it');
});

test('board: reshaped from reloaded nodes, a taken-over PR goes back once its author pushes', () => {
  const id = 'PR_7';
  const takenOver = node({ id, author: user('alban'), head: { nodes: [{ commit: { committedDate: ago(1), author: { user: user(ME) }, statusCheckRollup: null } }] } });
  const context = {
    me: ME, org: 'o', maxAgeDays: 60, warnings: [], cutoff: Date.now() - 60 * DAY, mergedCutoff: Date.now() - DAY,
    stale: new Set(), mineSet: new Set(), reviewSet: new Set([id]), requestedSet: new Set(), assignedSet: new Set(),
    mergedReviewedIds: new Set(), extraIds: new Set(),
  };

  const before = shapeBoard(new Map([[id, takenOver]]), context);
  assert.deepEqual([before.mine.length, before.reviews.length], [1, 0]);

  const pushedByAuthor = { ...takenOver, head: { nodes: [{ commit: { committedDate: ago(0), author: { user: user('alban') }, statusCheckRollup: null } }] } };
  const after = shapeBoard(new Map([[id, pushedByAuthor]]), context);
  assert.deepEqual([after.mine.length, after.reviews.length], [0, 1]);
  assert.deepEqual([...context.reviewSet], [id], 'the discovery context is left as found');
});

test('board: a PR I reviewed that merges between two searches stays on the board', () => {
  const id = 'PR_9';
  const context = {
    me: ME, org: 'o', maxAgeDays: 60, warnings: [], cutoff: Date.now() - 60 * DAY, mergedCutoff: Date.now() - DAY,
    stale: new Set(), mineSet: new Set(), reviewSet: new Set([id]), requestedSet: new Set(), assignedSet: new Set(),
    // The last search saw it open: it is not among the merged-and-reviewed ones yet.
    mergedReviewedIds: new Set(), extraIds: new Set(),
  };
  const merged = node({
    id, state: 'MERGED', merged: true, mergedAt: ago(0.01),
    reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'APPROVED', body: '', submittedAt: ago(0.5), url: 'u' }] },
  });
  assert.equal(shapeBoard(new Map([[id, merged]]), context).reviews.length, 1);

  const notMine = node({ id, state: 'MERGED', merged: true, mergedAt: ago(0.01) });
  assert.equal(shapeBoard(new Map([[id, notMine]]), context).reviews.length, 0, 'a merge I never reviewed is not my news');
});

// /verify-fixes posts a body finding's "Closed" verdict as a PR comment after my answer, and
// the card stayed "to fix" on a remark that asked nothing.
test('my PR: a /verify-fixes comment settles the conversation only when every verdict in it does', () => {
  const marker = verdict => `<!-- claudine:v1 {"kind":"verification","run":"r","verdict":"${verdict}","method":"read"} -->`;
  const verdicts = (...each) => ({
    ...issueComment(['Scra3', ago(0.5)]),
    body: each.map(verdict => `**${verdict}**: the README now lists it.\n${marker(verdict)}`).join('\n\n'),
  });
  const myAnswer = issueComment([ME, ago(1)]);

  const closed = mineWith({ comments: { nodes: [myAnswer, verdicts('closed', 'accepted')] } });
  assert.equal(closed.toFix.length, 0);

  const reopened = mineWith({ comments: { nodes: [myAnswer, verdicts('closed', 'reopened')] } });
  assert.equal(reopened.toFix.length, 1, 'one reopened finding hands the turn back');

  const prose = mineWith({ comments: { nodes: [myAnswer, issueComment(['Scra3', ago(0.5)])] } });
  assert.equal(prose.toFix.length, 1, 'a comment with no marker is a remark, as before');
});

// Observed on agent-ruby#424.
const journalBody = verdict => [
  '### Forest Validator · Review: findings posted',
  '| When (UTC) | Commit | Step | Result |',
  `<!-- claudine:journal ${JSON.stringify({ rows: [], verdict })} -->`,
].join('\n\n');
const journalBy = (login, verdict = null) => ({ ...issueComment([login, ago(0.2)]), body: journalBody(verdict) });

test('my PR: a Validator journal with no actionable verdict is not a remark to answer', () => {
  const answered = thread({ comments: [['hercemer42', ago(0.2)], [ME, ago(0.1)]] });
  const pr = mineWith({ reviewDecision: 'REVIEW_REQUIRED', comments: { nodes: [journalBy('hercemer42')] }, reviewThreads: { nodes: [answered] } });
  assert.equal(pr.toFix.length, 0);
  assert.equal(pr.bucket, 'waiting');

  const low = mineWith({ comments: { nodes: [journalBy('hercemer42', { sha: 'a', level: 'low' })] } });
  assert.equal(low.toFix.length, 0);
});

test('my PR: a Validator journal rating the merge risk medium or high still asks me to act', () => {
  for (const level of ['medium', 'high']) {
    const pr = mineWith({ comments: { nodes: [journalBy('hercemer42', { sha: 'a', level })] } });
    assert.equal(pr.toFix.length, 1, level);
  }
});

test('my PR: a comment quoting a Validator journal stays a remark', () => {
  const quoted = { ...issueComment(['hercemer42', ago(0.2)]), body: `Why did it fail? Please fix X.\n\n${journalBody(null).replace(/^/gm, '> ')}` };
  assert.equal(mineWith({ comments: { nodes: [quoted] } }).toFix.length, 1);
  assert.equal(mineWith({ comments: { nodes: [issueComment(['hercemer42', ago(0.2)])] } }).toFix.length, 1);
});

test('reviewing: my own Validator journal still counts as having reviewed', () => {
  const pr = node({ comments: { nodes: [journalBy(ME)] } });
  const decorated = decorateReview(baseShape(pr, ME), ME, true);
  assert.equal(decorated.iHaveReviewed, true);
  assert.ok(!decorated.reasons.some(r => r.kind === 'to-review'));
});

test('lastActivity ignores a Validator journal, reposted at every step', () => {
  const pr = node({ createdAt: ago(30), comments: { nodes: [journalBy('hercemer42')] } });
  assert.ok((Date.now() - new Date(lastActivity(pr))) / DAY > 5);
});

test('my PR: reviewers carry their last verdict, a pending request first among the waiting', () => {
  const review = (login, state, at) => ({ id: `R_${login}_${at}`, author: user(login), state, body: '', submittedAt: ago(at), url: 'u' });
  const pr = baseShape(node({
    author: user(ME),
    reviews: { nodes: [
      review('alice', 'CHANGES_REQUESTED', 3), review('alice', 'APPROVED', 1), review('alice', 'COMMENTED', 0.5),
      review('bob', 'CHANGES_REQUESTED', 2), review('bob', 'COMMENTED', 1),
      review('carol', 'COMMENTED', 2),
      review('dave', 'APPROVED', 3),
      { ...review('macroscope', 'COMMENTED', 1), author: bot('macroscope') },
      review(ME, 'COMMENTED', 1),
    ] },
    reviewRequests: { nodes: [
      { requestedReviewer: { __typename: 'User', login: 'dave', avatarUrl: 'https://avatars/dave' } },
      { requestedReviewer: { __typename: 'User', login: 'erin', avatarUrl: 'https://avatars/erin' } },
      { requestedReviewer: { __typename: 'Team', name: 'core' } },
    ] },
  }), ME);

  assert.deepEqual(pr.reviewers.map(r => [r.login, r.state]), [
    ['bob', 'changes'],
    ['dave', 'pending'],
    ['erin', 'pending'],
    ['carol', 'commented'],
    ['alice', 'approved'],
  ], 'a comment after a verdict keeps the verdict; asked again is pending; bots, teams and the author left out');
  assert.equal(pr.reviewers.find(r => r.login === 'erin').avatarUrl, 'https://avatars/erin');
});

test('my PR: a dismissed review is a verdict to give again, never an older one brought back', () => {
  const review = (login, state, at) => ({ id: `R_${login}_${at}`, author: user(login), state, body: '', submittedAt: ago(at), url: 'u' });
  const pr = node({
    author: user(ME),
    reviews: { nodes: [
      review('alice', 'APPROVED', 3), review('alice', 'DISMISSED', 2),
      review('bob', 'DISMISSED', 2),
      review('carol', 'CHANGES_REQUESTED', 3), review('carol', 'DISMISSED', 1),
    ] },
  });
  const shaped = decorateMine(baseShape(pr, ME));
  assert.deepEqual(shaped.reviewers.map(r => [r.login, r.state]), [['alice', 'dismissed'], ['bob', 'dismissed'], ['carol', 'dismissed']]);
  assert.equal(shaped.changesRequested.length, 0, 'the faces and the "changes requested" reason agree');
});

test('my PR: a bot asked for a review is no pending reviewer', () => {
  const pr = baseShape(node({
    author: user(ME),
    reviewRequests: { nodes: [
      { requestedReviewer: { __typename: 'User', login: 'macroscopeapp' } },
      { requestedReviewer: { __typename: 'User', login: 'renovate[bot]' } },
      { requestedReviewer: { __typename: 'User', login: 'erin' } },
    ] },
  }), ME);
  assert.deepEqual(pr.reviewers.map(r => r.login), ['erin']);
});

const reviewOf = (login, state, at, author = user(login)) => ({ id: `R_${login}_${at}_${state}`, author, state, body: '', submittedAt: ago(at), url: 'u' });
const asked = (login, avatarUrl) => ({ requestedReviewer: { __typename: 'User', login, ...(avatarUrl && { avatarUrl }) } });

test('my PR: the five reviewer states in the order that decides who goes behind +N', () => {
  const pr = baseShape(node({
    author: user(ME),
    reviews: { nodes: [
      reviewOf('approver', 'APPROVED', 1),
      reviewOf('commenter', 'COMMENTED', 1),
      reviewOf('dismissed', 'DISMISSED', 1),
      reviewOf('blocker', 'CHANGES_REQUESTED', 1),
    ] },
    reviewRequests: { nodes: [asked('waiting')] },
  }), ME);
  assert.deepEqual(pr.reviewers.map(r => [r.login, r.state]), [
    ['blocker', 'changes'], ['waiting', 'pending'], ['dismissed', 'dismissed'], ['commenter', 'commented'], ['approver', 'approved'],
  ]);
});

test('my PR: after a dismissal, a new verdict counts and a comment does not', () => {
  const pr = baseShape(node({
    author: user(ME),
    reviews: { nodes: [
      reviewOf('alice', 'DISMISSED', 2), reviewOf('alice', 'APPROVED', 1),
      reviewOf('bob', 'DISMISSED', 2), reviewOf('bob', 'COMMENTED', 1),
    ] },
  }), ME);
  assert.deepEqual(pr.reviewers.map(r => [r.login, r.state]), [['bob', 'dismissed'], ['alice', 'approved']]);
});

test('my PR: asked again after requesting changes, the reviewer is pending and the reason drops', () => {
  const pr = decorateMine(baseShape(node({
    author: user(ME),
    reviews: { nodes: [reviewOf('alice', 'CHANGES_REQUESTED', 2, { ...user('alice'), avatarUrl: 'https://avatars/alice' })] },
    reviewRequests: { nodes: [asked('alice')] },
  }), ME));
  assert.deepEqual(pr.reviewers.map(r => [r.login, r.state]), [['alice', 'pending']]);
  assert.equal(pr.reviewers[0].avatarUrl, 'https://avatars/alice', 'the request has no avatar, the review has one');
  assert.equal(pr.changesRequested.length, 0);
});

test('my PR: a bot requesting changes shows its face, as the reason it raises does', () => {
  const shaped = reviews => decorateMine(baseShape(node({ author: user(ME), reviews: { nodes: reviews } }), ME));
  const blocking = shaped([reviewOf('coderabbit', 'CHANGES_REQUESTED', 1, bot('coderabbit'))]);
  assert.deepEqual(blocking.reviewers.map(r => [r.login, r.state]), [['coderabbit', 'changes']]);
  assert.deepEqual(blocking.changesRequested.map(r => r.author), ['coderabbit']);

  const settled = shaped([reviewOf('coderabbit', 'CHANGES_REQUESTED', 2, bot('coderabbit')), reviewOf('coderabbit', 'APPROVED', 1, bot('coderabbit'))]);
  assert.deepEqual(settled.reviewers, [], 'once it approves, a bot is left out again');
});

test('my PR: on a PR I took over, my own review and a request to me are not among the reviewers', () => {
  const pr = baseShape(node({
    author: user('former'),
    reviews: { nodes: [reviewOf(ME, 'APPROVED', 1), reviewOf('alice', 'COMMENTED', 1)] },
    reviewRequests: { nodes: [asked(ME)] },
  }), ME);
  assert.deepEqual(pr.reviewers.map(r => r.login), ['alice']);
});

// Observed on forestadmin-server#8565: its merge pipeline failed at 14:53, main was fixed,
// and 1.1220.2 shipped it at 17:16, yet the card stayed red as a release to fix.
test('my PR: a release published after its failed pipeline settles it', () => {
  const failedAt = ago(1);
  const merged = releasedAt => decorateMine(baseShape(node({
    author: user(ME),
    merged: true,
    mergedAt: ago(1.1),
    baseRefName: 'main',
    repository: {
      nameWithOwner: 'o/r',
      defaultBranchRef: { name: 'main' },
      latestRelease: releasedAt && { tagName: 'v2', url: 'u', publishedAt: releasedAt },
    },
    mergeCommit: { oid: 'x', statusCheckRollup: { state: 'FAILURE' }, checkSuites: { nodes: [
      suite('push', 'Build, Test and Deploy', 'FAILURE', { updatedAt: failedAt }),
    ] } },
  }), ME));

  const shipped = merged(ago(0.5));
  assert.equal(shipped.pipelineOutcome, 'done');
  assert.equal(shipped.pipelineFailure, null);
  assert.deepEqual(shipped.reasons, []);

  assert.equal(merged(null).pipelineOutcome, 'failed', 'no release since: still to fix');
  assert.equal(merged(ago(1.05)).pipelineOutcome, 'failed', 'a release cut before the failure need not carry the merge');
});

// A :pr-radar: reaction on a Slack announcement: no search found the PR, so it comes in as
// an extra id, claimed. Whose PR it is decides the side, the usual rules decide the rest.
const claimContext = (id, extra = {}) => ({
  me: ME, org: 'o', maxAgeDays: 60, warnings: [], cutoff: Date.now() - 60 * DAY, mergedCutoff: Date.now() - DAY,
  stale: new Set(), mineSet: new Set(), reviewSet: new Set(), requestedSet: new Set(), assignedSet: new Set(),
  mergedReviewedIds: new Set(), extraIds: new Set([id]), claimedSet: new Set([id]), ...extra,
});

test('board: a bot-authored card says so, for the linked PRs to leave its title alone', () => {
  const id = 'PR_bot';
  const board = shapeBoard(new Map([[id, node({ id, author: bot('dependabot') })]]), claimContext(id));
  assert.equal([...board.mine, ...board.reviews][0].authorIsBot, true);
});

test('board: a PR claimed on Slack is a review I owe, and says why it is there', () => {
  const id = 'PR_C';
  const board = shapeBoard(new Map([[id, node({ id, author: user('nbouliol') })]]), claimContext(id));
  assert.equal(board.reviews.length, 1);
  const [card] = board.reviews;
  assert.equal(card.claimed, true);
  assert.equal(card.reviewOwedByMe, true);
  assert.deepEqual(card.reasons.map(r => r.kind), ['to-review']);
});

test('board: a claimed PR I already reviewed follows the usual rules', () => {
  const id = 'PR_C';
  const reviewed = node({
    id, author: user('nbouliol'), reviews: { nodes: [{ author: user(ME), state: 'APPROVED', submittedAt: ago(0.1), url: 'u', body: '' }] },
  });
  const [card] = shapeBoard(new Map([[id, reviewed]]), claimContext(id)).reviews;
  assert.equal(card.claimed, true);
  assert.equal(card.reasons.some(r => r.kind === 'to-review'), false, 'nothing owed once reviewed');
});

test('board: claiming my own PR keeps it on my side', () => {
  const id = 'PR_C';
  const board = shapeBoard(new Map([[id, node({ id, author: user(ME) })]]), claimContext(id));
  assert.deepEqual([board.mine.length, board.reviews.length], [1, 0]);
});

test('board: a PR no longer claimed and found by no search leaves the board', () => {
  const id = 'PR_C';
  const board = shapeBoard(new Map([[id, node({ id, author: user('nbouliol') })]]), claimContext(id, { extraIds: new Set(), claimedSet: new Set() }));
  assert.deepEqual([board.mine.length, board.reviews.length], [0, 0]);
});

test('board: a review card nobody claimed carries no claimed pill', () => {
  const id = 'PR_N';
  const context = claimContext(id, { extraIds: new Set(), claimedSet: new Set(), reviewSet: new Set([id]) });
  const [card] = shapeBoard(new Map([[id, node({ id, author: user('nbouliol') })]]), context).reviews;
  assert.equal(card.claimed, false);
});

test('claims: links outside the org are left out, and one unknown PR does not take the others with it', async () => {
  const known = { 'forestadmin/agent-ruby#409': 'ID_409', 'matthv/pr-radar#15': 'ID_15' };
  const asked = [];
  const resolve = async refs => {
    asked.push(refs.length);
    const keys = refs.map(ref => `${ref.owner}/${ref.name}#${ref.number}`);
    if (keys.some(key => !known[key])) throw new Error('Could not resolve to a PullRequest');
    return keys.map(key => known[key]);
  };
  const warnings = [];
  const ids = await resolveClaimed([
    { repo: 'forestadmin/agent-ruby', number: 409 },
    { repo: 'ForestAdmin/agent-ruby', number: 99999 },
    { repo: 'someorg/private', number: 12 },
    { repo: 'matthv/pr-radar', number: 15 },
  ], { org: 'ForestAdmin', extraRepos: ['matthv/pr-radar'] }, warnings, resolve);
  assert.deepEqual(ids, ['ID_409', 'ID_15']);
  assert.deepEqual(warnings.map(w => [w.source, w.refs]), [['claims-missing', ['ForestAdmin/agent-ruby#99999']]]);
  assert.equal(asked[0], 3, 'someorg is never asked about');
});

test('claims: GitHub failing is a lost source, not a list of unknown PRs', async () => {
  const warnings = [];
  const ids = await resolveClaimed(
    [{ repo: 'ForestAdmin/agent-ruby', number: 409 }, { repo: 'ForestAdmin/agent-ruby', number: 410 }],
    { org: 'ForestAdmin', extraRepos: [] },
    warnings,
    async () => { throw new Error('read ECONNRESET'); },
  );
  assert.deepEqual(ids, []);
  assert.deepEqual(warnings.map(w => w.source), ['claims-resolve']);
  const { LOSING_SOURCES } = require('../github');
  assert.ok(LOSING_SOURCES.includes('claims-resolve'), 'the webhook keeps the last statuses meanwhile');
});

// A review claimed through a plugin (the validator's `validate` label, say): the plugin says whose turn it
// is until my first review after the claim, and a bot's turn has a group of its own.
test('board: a claimed review is held by whoever the plugin says has the turn, until I review', () => {
  const id = 'PR_11';
  const context = {
    me: ME, org: 'o', maxAgeDays: 60, warnings: [], cutoff: Date.now() - 60 * DAY, mergedCutoff: Date.now() - DAY,
    stale: new Set(), mineSet: new Set(), reviewSet: new Set([id]), requestedSet: new Set(), assignedSet: new Set(),
    mergedReviewedIds: new Set(), extraIds: new Set(),
  };
  const turn = (turn, why, claimedBy = ME) => [{ name: 'p', decorate: () => ({ review: { claimedBy, since: ago(1), turn, why } }) }];
  const card = (plugins, overrides = {}) => shapeBoard(new Map([[id, node({ id, ...overrides })]]), context, [], plugins).reviews[0];

  assert.deepEqual([card(turn('bot')).bucket, card(turn('bot')).needsAction], ['bot', false]);
  assert.equal(card(turn('author')).bucket, 'waiting');
  const mine = card(turn('me', null));
  assert.deepEqual([mine.bucket, mine.needsAction, mine.reasons], ['action', true, [{ kind: 'claim', text: null }]]);
  assert.deepEqual(card(turn('me', 'verify the fixes')).reasons, [{ kind: 'claim', text: 'verify the fixes' }]);
  assert.equal(card(turn('bot', null, 'someone-else')).bucket, 'idle', 'someone else’s claim holds nothing of mine');

  // My review after the claim hands the card back to the usual rules; one from before it does not.
  const reviewed = at => ({ reviews: { nodes: [{ id: 'R_1', author: user(ME), state: 'APPROVED', body: '', submittedAt: at, url: 'u' }] } });
  assert.equal(card(turn('bot'), reviewed(ago(0.5))).bucket, 'idle');
  assert.equal(card(turn('bot'), reviewed(ago(2))).bucket, 'bot');

  // A remark of mine in a thread releases it like a review does.
  const remarked = at => ({ reviewThreads: { nodes: [thread({ comments: [[ME, at]] })] } });
  assert.equal(card(turn('bot'), remarked(ago(0.5))).bucket, 'waiting', 'my remark now waits on the author');
  assert.equal(card(turn('bot'), remarked(ago(2))).bucket, 'bot');

  // My login in another case is still me; a merged PR is history, and a claim from the future is none.
  assert.equal(card(turn('bot', null, ME.toUpperCase())).bucket, 'bot');
  const merged = shapeBoard(new Map([[id, node({ id, merged: true, mergedAt: ago(0.1), state: 'MERGED' })]]), { ...context, mergedReviewedIds: new Set([id]) }, [], turn('me')).reviews[0];
  assert.deepEqual([merged.bucket, merged.needsAction], ['merged', false]);
  const future = [{ name: 'p', decorate: () => ({ review: { claimedBy: ME, since: '12345', turn: 'bot' } }) }];
  assert.equal(card(future).bucket, 'idle');

  // A plugin that throws leaves the card to the usual rules and says so once.
  const broken = [{ name: 'broken', decorate: () => { throw new Error('boom'); } }];
  const board = shapeBoard(new Map([[id, node({ id })]]), { ...context, warnings: [] }, [{ source: 'plugin', message: 'old' }], broken);
  assert.deepEqual(board.warnings, [{ source: 'plugin', message: 'broken failed on 1 PR(s), first o/r#1: boom' }]);
});
