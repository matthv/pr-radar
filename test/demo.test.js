'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const demo = require('../demo');
const { parseRoomUrl, roomLink } = require('../room');
const { changesSince } = require('../public/since');
const { DEFAULTS } = require('../public/order');

const kinds = prs => new Set(prs.flatMap(pr => pr.reasons.map(reason => reason.kind)));
const buckets = prs => new Set(prs.map(pr => pr.bucket));

test('demo: my side shows every group and every reason to act', () => {
  const { mine } = demo.payload(false);
  assert.deepEqual([...buckets(mine)].sort(), ['action', 'idle', 'merged', 'ready', 'waiting']);
  for (const kind of ['threads', 'changes-requested', 'ci', 'gate', 'conflict', 'merge-pipeline']) {
    assert.ok(kinds(mine).has(kind), kind);
  }
  const merged = mine.filter(pr => pr.merged);
  assert.ok(merged.some(pr => pr.pipelineOutcome === 'running'));
  assert.ok(merged.some(pr => pr.release));
  assert.ok(merged.some(pr => pr.pipelineFailure?.workflow));
  assert.ok(mine.some(pr => pr.isDraft));
  assert.ok(mine.some(pr => pr.author !== 'matthv'), 'a taken-over PR');
});

test('demo: the review side shows every group and every reason to act', () => {
  const { reviews } = demo.payload(false);
  assert.deepEqual([...buckets(reviews)].sort(), ['action', 'bot', 'idle', 'merged', 'waiting']);
  for (const kind of ['to-review', 'answers', 'recheck']) assert.ok(kinds(reviews).has(kind), kind);
  assert.ok(reviews.some(pr => pr.gate?.waiting && pr.ciState === 'SUCCESS'), 'a gate beside a green CI');
});

test('demo: every bucket on the board has a place in the section order', () => {
  const { mine, reviews } = demo.payload(false);
  assert.deepEqual([...buckets(mine)].sort(), [...DEFAULTS.mine].sort());
  assert.deepEqual([...buckets(reviews)].sort(), [...DEFAULTS.reviews].sort());
});

test('demo: a manual refresh brings a new review in, the next one takes it back', () => {
  const before = demo.payload(false).reviews.length;
  assert.equal(demo.payload(true).reviews.length, before + 1);
  assert.equal(demo.payload(true).reviews.length, before);
});

test('demo: the standup notes cover every PR the page asks about', async () => {
  const board = demo.payload(false);
  const { text } = await demo.notes({ lang: 'fr', mine: board.mine.map(pr => pr.id), reviews: board.reviews.map(pr => pr.id) });
  for (const pr of [...board.mine, ...board.reviews]) assert.match(text, new RegExp(`#${pr.number}\\b`));
});

test('demo: its starting notes sit on cards the board shows', () => {
  const board = demo.payload(false);
  const ids = new Set([...board.mine, ...board.reviews].map(pr => pr.id));
  const noted = Object.keys(board.demoNotes);
  assert.equal(noted.length, 2);
  for (const id of noted) assert.ok(ids.has(id), id);
});

test('demo: ticket pills have a workspace to link to', () => {
  const board = demo.payload(false);
  const tickets = new Set([...board.mine, ...board.reviews].map(pr => pr.ticket).filter(Boolean));
  assert.deepEqual([...tickets].sort(), ['PRD-812', 'PRD-845']);
  assert.match(demo.LINEAR_URL, /^https:\/\/linear\.app\//);
});

test('demo: the PRs of one ticket point at each other, the others at nothing', () => {
  const board = demo.payload(false);
  const twins = Object.fromEntries([...board.mine, ...board.reviews].map(pr => [pr.number, pr.twins.map(t => t.number).sort()]));
  assert.deepEqual([twins[10012], twins[8561]], [[8561], [10012]], 'PRD-812, across two repos');
  assert.deepEqual([twins[1942], twins[1943], twins[8549]], [[1943, 8549], [1942, 8549], [1942, 1943]], 'PRD-845, three PRs');
  assert.deepEqual(twins[830], [], 'a PR of its own');
  const urls = [...board.mine, ...board.reviews].map(pr => pr.slackUrl).filter(Boolean);
  assert.equal(new Set(urls).size, urls.length, 'one announcement per PR, as the real board reads them');
});

test('demo: two announcements wait for a review, each with its link, none on the board', () => {
  const board = demo.payload(false);
  const onBoard = new Set([...board.mine, ...board.reviews].map(pr => pr.id));
  assert.equal(board.orphans.prs.length, 2);
  for (const pr of board.orphans.prs) {
    assert.ok(pr.slackUrl && !onBoard.has(pr.id));
    assert.ok(pr.waitingDays >= board.orphans.days);
  }
});

test('demo: my PRs offer their Claude session, the reviews do not', () => {
  const { mine, reviews } = demo.payload(false);
  assert.ok(mine.every(pr => pr.claudeSession === true));
  assert.ok(reviews.every(pr => pr.claudeSession === false));
});

test('demo: the repos it colours are on the board', () => {
  const board = demo.payload(false);
  const repos = new Set([...board.mine, ...board.reviews].map(pr => pr.repo));
  for (const repo of Object.keys(board.demoRepoColors)) assert.ok(repos.has(repo), repo);
});

test('demo: its older photos sit on cards the board shows, each with something to say', () => {
  const board = demo.payload(false);
  const prs = new Map([...board.mine, ...board.reviews].map(pr => [pr.id, pr]));
  const photos = Object.entries(board.demoSeen);
  assert.ok(photos.length >= 4);
  for (const [id, photo] of photos) {
    assert.ok(prs.has(id), id);
    assert.ok(changesSince(photo, prs.get(id), board.me).length, `${id} says nothing`);
  }
});

test('demo: two polls give the same cards, so nothing reads as changed between them', () => {
  const strip = board => JSON.stringify([board.mine, board.reviews]);
  assert.equal(strip(demo.payload(false)), strip(demo.payload(false)));
});

test('demo: a PR claimed on Slack shows, owed and marked', () => {
  const claimed = demo.payload(false).reviews.find(pr => pr.claimed);
  assert.ok(claimed, 'a claimed card on the review side');
  assert.equal(claimed.reviewOwedByMe, true);
});

test('demo: who is online shows three people, one behind, and two seen recently', () => {
  const { hub } = demo;
  assert.equal(hub.status, 'online');
  assert.equal(hub.presence.online.length, 3);
  assert.ok(hub.presence.online.some(person => person.radars.some(radar => radar.behind > 0)));
  assert.equal(hub.presence.recent.length, 2);
  assert.ok(hub.presence.online.every(person => person.avatarUrl));
});

test('demo: one teammate available, one in focus, and a kudos received', () => {
  const { hub } = demo;
  const states = hub.presence.online.map(person => person.availability);
  assert.ok(states.includes('available'));
  assert.ok(states.includes('focus'));
  assert.equal(hub.kudos.length, 1);
});

test('demo: a wizz comes straight back, plain or on the same PR, and a refused one does not', () => {
  const { hub } = demo;
  const online = new Set(hub.presence.online.map(person => person.login));
  const { mine, reviews } = demo.payload(false);
  const nudgeable = [
    ...mine.filter(pr => pr.state === 'OPEN' && pr.reviewers?.some(r => online.has(r.login) && r.state !== 'approved')),
    ...reviews.filter(pr => pr.state === 'OPEN' && online.has(pr.author)),
  ];
  assert.ok(nudgeable.length > 0);
  const before = hub.wizzes.length;
  demo.wizzBack('christophebrun-forest', null);
  assert.equal(hub.wizzes.length, before);
  demo.wizzBack('bexchauveto', nudgeable[0].url);
  demo.wizzBack('bexchauveto', nudgeable[0].url);
  assert.equal(hub.wizzes.length, before + 1);
  assert.equal(hub.wizzes.at(-1).from, 'bexchauveto');
  assert.match(hub.wizzes.at(-1).ref, /^[0-9a-f]{64}$/);
});

test('demo: my room and a teammate\'s are Meet links the page will show', () => {
  assert.equal(parseRoomUrl(demo.ROOM_URL).url, demo.ROOM_URL);
  assert.equal(demo.hub.room, demo.ROOM_URL);
  const rooms = demo.hub.presence.online.filter(person => person.room);
  assert.ok(rooms.length >= 2);
  for (const person of rooms) assert.equal(roomLink(person.room), person.room);
});
