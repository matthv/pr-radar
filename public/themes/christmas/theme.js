'use strict';

(() => {
  const seeded = seed => {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
  };
  const hash = text => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16_777_619), 2_166_136_261);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  function flakes({ seed, count, className, size, duration }) {
    const random = seeded(seed);
    return Array.from({ length: count }, () => {
      const s = (size[0] + random() * (size[1] - size[0])).toFixed(1);
      const d = (duration[0] + random() * (duration[1] - duration[0])).toFixed(1);
      return `<i class="${className}" style="--x:${(random() * 100).toFixed(1)}%;--y0:${(random() * 100).toFixed(1)}vh;--s:${s}px;--d:${d}s;--delay:${(-random() * d).toFixed(1)}s;--sway:${((random() - 0.5) * 60).toFixed(0)}px"></i>`;
    }).join('');
  }

  const GROUND = '<div class="xm-ground"><svg viewBox="0 0 1440 60" preserveAspectRatio="none">'
    + '<path class="drift" d="M0 30C140 14 260 24 380 28S620 10 780 22 1080 36 1230 20 1380 18 1440 24V60H0Z"/>'
    + '<path class="shade" d="M0 48C220 42 420 50 700 46S1200 44 1440 48V60H0Z"/></svg></div>';

  const pine = (x, ground, height, random) => {
    const width = height * (0.4 + random() * 0.16);
    const trunk = height * 0.08;
    const tiers = height > 140 ? 4 : 3;
    const span = height - trunk;
    const top = ground - height;
    const f = n => n.toFixed(1);
    let tree = `<rect class="trunk" x="${f(x - width * 0.05)}" y="${f(ground - trunk - 2)}" width="${f(width * 0.1)}" height="${f(trunk + 2)}"/>`;
    for (let i = 0; i < tiers; i += 1) {
      const y0 = top + span * i / (tiers + 0.6);
      const y1 = top + span * (i + 1.6) / (tiers + 0.6);
      const half = width / 2 * (i + 1.6) / (tiers + 0.6);
      tree += `<path class="tree" d="M${f(x)} ${f(y0)}L${f(x + half)} ${f(y1)}Q${f(x)} ${f(y1 - height * 0.04)} ${f(x - half)} ${f(y1)}Z"/>`;
    }
    return tree;
  };
  // A forest in three depths, the far ones paler, so it reads as distance and stays quiet behind the cards.
  function forest({ seed, depth: layer, height, count, size }) {
    const random = seeded(seed);
    const width = 2400;
    const trees = Array.from({ length: count }, (_, i) =>
      pine((i + 0.15 + random() * 0.7) * width / count, height, size[0] + random() * (size[1] - size[0]), random));
    return `<svg class="xm-forest ${layer}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMax slice">${trees.join('')}</svg>`;
  }
  const FOREST = forest({ seed: 1, depth: 'far', height: 200, count: 64, size: [50, 115] })
    + forest({ seed: 2, depth: 'mid', height: 240, count: 34, size: [85, 175] })
    + forest({ seed: 3, depth: 'near', height: 290, count: 17, size: [150, 270] });

  const TINTS = ['red', 'green', 'gold', 'blue'];
  const GIFT = tint => `<svg class="xm-gift ${tint}" viewBox="0 0 20 20">`
    + '<rect class="box" x="2.5" y="8" width="15" height="11" rx="1.4"/><rect class="lid" x="1.5" y="5.6" width="17" height="3.8" rx="1"/>'
    + '<rect class="ribbon" x="8.7" y="5.6" width="2.6" height="13.4"/><path class="ribbon" d="M10 5.6C6.5 .4 2.8 3.2 6.6 5.6ZM10 5.6C13.5 .4 17.2 3.2 13.4 5.6Z"/></svg>';

  const box = (x, y, w, h, tint) => {
    const lid = h * 0.28;
    const mid = x + w / 2;
    return `<g class="xm-gift ${tint}"><rect class="box" x="${x}" y="${y + lid * 0.6}" width="${w}" height="${h - lid * 0.6}" rx="1"/>`
      + `<rect class="lid" x="${x - 0.8}" y="${y}" width="${w + 1.6}" height="${lid}" rx=".8"/>`
      + `<rect class="ribbon" x="${mid - 1.1}" y="${y}" width="2.2" height="${h}"/>`
      + `<path class="ribbon" d="M${mid} ${y}C${mid - 3.5} ${y - 4.5} ${mid - 6.5} ${y - 2} ${mid - 3} ${y}ZM${mid} ${y}C${mid + 3.5} ${y - 4.5} ${mid + 6.5} ${y - 2} ${mid + 3} ${y}Z"/></g>`;
  };
  // Tucked around the snowman's feet, so the pile adds nothing over the cards he does not already cover.
  const PILE = '<svg class="xm-pile" viewBox="0 0 62 40">'
    + box(1, 22, 19, 16, 'red') + box(4, 11, 13, 11, 'green') + box(44, 25, 15, 13, 'gold') + box(20, 30, 10, 8, 'blue')
    + '<ellipse class="drift" cx="31" cy="39.5" rx="31" ry="3"/></svg>';

  const SNOWMAN = '<svg class="xm-snowman" viewBox="0 0 60 84">'
    + '<ellipse class="mound" cx="30" cy="82" rx="30" ry="6"/>'
    + '<circle class="body" cx="30" cy="62" r="17"/><circle class="body" cx="30" cy="35" r="12"/>'
    + '<g class="arm left"><path d="M19 52 7 44M10 46 6 41M10 46 5 47"/></g>'
    + '<g class="arm right"><path d="M41 52 53 42M50 44 54 39M50 44 56 45"/></g>'
    + '<path class="scarf" d="M19 42Q30 49 41 42L41 46Q30 52 19 46Z"/><path class="scarf" d="M35 46l3 10-5 1-2-10z"/>'
    + '<rect class="hat" x="19" y="21" width="22" height="3" rx="1.5"/><path class="hat" d="M22 22 23.5 8h13L38 22z"/><rect class="band" x="23" y="17" width="14" height="2.6"/>'
    + '<circle class="coal" cx="26" cy="32" r="1.4"/><circle class="coal" cx="34" cy="32" r="1.4"/>'
    + '<path class="nose" d="M30 35.5 38 38 30 38.5z"/>'
    + '<path class="smile" d="M25.5 40Q30 43 34.5 40"/>'
    + '<circle class="coal" cx="30" cy="57" r="1.5"/><circle class="coal" cx="30" cy="64" r="1.5"/><circle class="coal" cx="30" cy="71" r="1.5"/></svg>';

  const reindeer = (x, y, lead) => `<g transform="translate(${x} ${y})">`
    + '<ellipse cx="22" cy="16" rx="11" ry="5.2"/><path d="M13.5 14 8 6.5 11.5 5.2 17 12Z"/><ellipse cx="7" cy="6.2" rx="4.2" ry="2.6"/>'
    + '<path class="antler" d="M9.5 4 11 -2.5M10.6 -.5 13.5 -2M7.8 4 6.6 -2.5M7 -.5 4.4 -2"/>'
    + '<path class="leg" d="M14 19 7 23.5M15.5 20 9.5 26.5M29 19.5 37 22.5M30.5 18 38.5 17.5"/><circle cx="33" cy="12.5" r="1.8"/>'
    + (lead ? '<circle class="nose" cx="2.9" cy="6.4" r="1.7"/>' : '')
    + '</g>';
  const SLEIGH = '<svg class="xm-sleigh" viewBox="0 -8 182 66">'
    + '<path class="rein" d="M10 10Q60 20 112 34"/>'
    + `<g class="team">${reindeer(0, 4, true)}${reindeer(34, 9)}${reindeer(68, 14)}</g>`
    + '<circle class="sack" cx="158" cy="20" r="8.5"/>'
    + '<circle class="coat" cx="140" cy="22" r="9"/><circle class="face" cx="134" cy="11.5" r="4.8"/>'
    + '<path class="beard" d="M129.3 12.5Q134 23 138.8 12.5Z"/>'
    + '<path class="coat" d="M129 9.2 139 9.2Q138 1 146.5 2.2 138.5 -2.5 130.2 4Z"/><circle class="beard" cx="146.5" cy="2.2" r="1.9"/><rect class="beard" x="128.6" y="7.8" width="10.8" height="2.4" rx="1.2"/>'
    + '<path class="body" d="M112 40Q112 28 124 28H160Q168 22 172 14 176 22 170 34L166 44H118Z"/>'
    + '<path class="runner" d="M106 50H168Q178 50 176 42M120 44 118 50M160 44 162 50"/></svg>';

  const ELF = '<svg class="xm-elf" viewBox="-2 -2 30 36"><g class="walk">'
    + '<path class="boot" d="M8 29h4v3H6.5Q6 30 8 29ZM14 29h4q2 1 1.5 3H14Z"/>'
    + '<path class="tunic" d="M8 17h10l2.5 12h-15Z"/><rect class="belt" x="6.6" y="23" width="12.8" height="1.8"/><rect class="buckle" x="11.6" y="22.6" width="2.8" height="2.6" rx=".5"/>'
    + '<path class="ear" d="M8.4 12.5 5.6 10.6 8.6 14.6ZM17.6 12.5 20.4 10.6 17.4 14.6Z"/><circle class="face" cx="13" cy="13.2" r="4.4"/>'
    + '<circle class="eye" cx="11.4" cy="12.8" r=".6"/><circle class="eye" cx="14.6" cy="12.8" r=".6"/>'
    + '<path class="cap" d="M8.2 10.5Q9 1.5 18 -.5 15 3 17.8 10.5Z"/><circle class="pom" cx="18.4" cy="-.6" r="1.7"/><rect class="trim" x="7.6" y="9.4" width="10.8" height="2.2" rx="1.1"/>'
    + '<g class="shovel"><path class="handle" d="M15 19 25 27"/><path class="blade" d="M23.5 25.5 28.5 24 30 29.5 25 31Z"/></g>'
    + '</g></svg>';

  // Snow piles up on each card's top edge, drawn over the gap above it so it never hides what
  // the card says. Depth is kept per PR, so a board refresh redrawing the cards keeps it.
  const depth = new Map();
  // A card ready to merge carries a gift. One that becomes ready while the page is open waits
  // for the sleigh to fly over and drop it.
  const gifted = new Set();
  const known = new Set();
  const GROWTH_PER_SECOND = 1 / 240;
  const CARD = '.card[data-pr-url]';
  let generation = 0;
  let scene = null;

  function capShape(width, level, seed) {
    const random = seeded(seed);
    const thick = 3 + level * 12;
    const top = thick + 2;
    const left = 2;
    const right = width + 2;
    const points = [];
    for (let x = left + 5; x <= right - 5; x += 22 + random() * 26) {
      const edge = Math.min(x - left, right - x);
      const taper = Math.min(1, edge / 22) ** 0.7;
      points.push([x, top - thick * taper * (0.6 + random() * 0.5)]);
    }
    points.push([right - 5, top - thick * 0.25]);
    const droop = 2.5 + level * 4;
    let d = `M${left - 1.5},${top + droop}Q${left - 1},${top - 1} ${points[0][0]},${points[0][1]}`;
    for (let i = 1; i < points.length; i += 1) {
      const [px, py] = points[i - 1];
      const [x, y] = points[i];
      d += `Q${px},${py} ${((px + x) / 2).toFixed(1)},${((py + y) / 2).toFixed(1)}`;
    }
    d += `Q${right + 1},${top - 1} ${right + 1.5},${top + droop - 1}`;
    const drips = level > 0.55
      ? Array.from({ length: Math.floor(width / 140) }, () => {
        const x = left + 18 + random() * (width - 36);
        const length = 2 + random() * 3 * level;
        return `L${(x + 2.5).toFixed(1)},${top + 2}L${x.toFixed(1)},${(top + 2 + length).toFixed(1)}L${(x - 2.5).toFixed(1)},${top + 2}`;
      }).sort((a, b) => parseFloat(b.slice(1)) - parseFloat(a.slice(1))).join('')
      : '';
    d += `L${right - 8},${top + 2}${drips}L${left + 8},${top + 2}Z`;
    const glint = points.length > 3
      ? `<ellipse class="glint" cx="${points[2][0]}" cy="${(points[2][1] + 1.6).toFixed(1)}" rx="${(6 + level * 8).toFixed(1)}" ry=".8"/>`
      : '';
    return {
      height: top + droop + 6,
      offset: top,
      svg: `<path class="pile" d="${d}"/><path class="under" d="M${left + 8},${top + 0.6}H${right - 8}V${top + 2}H${left + 8}Z"/>${glint}`,
    };
  }

  function burst(fx, clumps) {
    const node = document.createElement('div');
    node.innerHTML = clumps.map(({ x, y, s, dx, dy, t }) =>
      `<i class="xm-clump" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;--s:${s.toFixed(1)}px;--dx:${dx.toFixed(0)}px;--dy:${dy.toFixed(0)}px;--r:${((Math.random() - 0.5) * 300).toFixed(0)}deg;--t:${t.toFixed(2)}s"></i>`).join('');
    fx.append(node);
    setTimeout(() => node.remove(), 1_800);
  }

  function start({ front }) {
    const fx = front.querySelector('.xm-fx');
    if (!fx) return;
    const mine = ++generation;
    // In the page's own coordinates, under the header: the page scrolling carries the snow
    // with the cards, with none of the lag of redrawing it on each scroll event.
    const page = document.createElement('div');
    page.className = 'xm-page';
    page.setAttribute('aria-hidden', 'true');
    document.body.append(page);
    const nodes = new WeakMap();
    const gifts = new WeakMap();
    const drawn = new WeakMap();
    const clips = new WeakMap();
    const elves = new WeakMap();
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    const clipping = element => {
      if (!clips.has(element)) {
        const { overflowX, overflowY } = getComputedStyle(element);
        clips.set(element, overflowX !== 'visible' || overflowY !== 'visible');
      }
      return clips.get(element);
    };
    const clippedTop = card => {
      let top = -Infinity;
      for (let parent = card.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (clipping(parent)) top = Math.max(top, parent.getBoundingClientRect().top);
      }
      return top;
    };

    function sync() {
      frame = 0;
      if (mine !== generation || !front.contains(fx)) return stop();
      const seen = new Set();
      for (const card of document.querySelectorAll(CARD)) {
        const key = card.dataset.prUrl;
        if (!depth.has(key)) depth.set(key, 0.45 + Math.random() * 0.35);
        const level = depth.get(key);
        let node = nodes.get(card);
        if (!node) {
          node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          node.classList.add('xm-cap');
          page.append(node);
          nodes.set(card, node);
        }
        seen.add(node);
        const rect = card.getBoundingClientRect();
        const bucket = `${Math.round(rect.width)}|${Math.round(level * 24)}`;
        if (drawn.get(node)?.bucket !== bucket) {
          const next = capShape(rect.width, level, hash(key));
          node.innerHTML = next.svg;
          node.setAttribute('width', rect.width + 4);
          node.setAttribute('height', next.height);
          drawn.set(node, { ...next, bucket });
        }
        const clipped = rect.width < 40 || rect.top < clippedTop(card);
        const hide = level < 0.04 || clipped;
        node.toggleAttribute('hidden', hide);
        if (!hide) {
          node.style.transform = `translate(${(rect.left + scrollX - 2).toFixed(1)}px,${(rect.top + scrollY - drawn.get(node).offset).toFixed(1)}px)`;
        }
        const elf = elves.get(card);
        if (elf) {
          elf.toggleAttribute('hidden', clipped);
          elf.style.left = `${(rect.left + scrollX + 6).toFixed(0)}px`;
          elf.style.top = `${(rect.top + scrollY - drawn.get(node).offset - 35).toFixed(0)}px`;
        }
        const ready = card.classList.contains('ready');
        if (!known.has(key)) {
          known.add(key);
          if (ready) gifted.add(key);
        }
        if (gifted.has(key) && ready && !clipped) {
          let gift = gifts.get(card);
          if (!gift) {
            gift = document.createElement('div');
            gift.className = 'xm-gift-at';
            gift.innerHTML = GIFT(TINTS[Math.abs(hash(key)) % TINTS.length]);
            page.append(gift);
            gifts.set(card, gift);
          }
          seen.add(gift);
          const sink = level < 0.04 ? -1 : (3 + level * 12) * 0.6;
          gift.style.transform = `translate(${(rect.left + scrollX + rect.width - 44).toFixed(1)}px,${(rect.top + scrollY - 22 - sink).toFixed(1)}px)`;
        }
      }
      for (const node of [...page.querySelectorAll('.xm-cap, .xm-gift-at')]) if (!seen.has(node)) node.remove();
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    // The window scrolling moves the page layer by itself; only a scrolled column moves a card.
    const onScroll = event => { if (event.target !== document) schedule(); };

    function fall(card, { wind = 0 } = {}) {
      const key = card.dataset.prUrl;
      const level = depth.get(key) ?? 0;
      if (level < 0.12) return;
      depth.set(key, 0);
      const node = nodes.get(card);
      if (!calm.matches && node && !node.hasAttribute('hidden')) {
        const rect = card.getBoundingClientRect();
        burst(fx, Array.from({ length: Math.round(6 + level * 16 + rect.width / 60) }, () => ({
          x: rect.left + 6 + Math.random() * (rect.width - 12),
          y: rect.top - 2 - Math.random() * level * 8,
          s: 2 + Math.random() * (2 + level * 4),
          dx: wind ? wind * (80 + Math.random() * 160) : (Math.random() - 0.5) * 30,
          dy: wind ? 20 + Math.random() * 60 : 60 + Math.random() * 90,
          t: 0.7 + Math.random() * 0.7,
        })));
      }
      schedule();
    }

    function add(card, amount) {
      const key = card.dataset.prUrl;
      depth.set(key, Math.min(1, (depth.get(key) ?? 0) + amount));
      schedule();
    }

    const onOver = event => {
      const card = event.target.closest?.(CARD);
      if (card && !card.contains(event.relatedTarget) && !card.classList.contains('xm-busy')) {
        fall(card);
        setTimeout(schedule, 200);
      }
    };
    const growth = setInterval(() => {
      for (const [key, level] of depth) depth.set(key, Math.min(1, level + GROWTH_PER_SECOND * 2));
      schedule();
    }, 2_000);
    const observer = new MutationObserver(schedule);
    const onClick = event => {
      if (calm.matches || event.button !== 0 || !getSelection().isCollapsed) return;
      if (event.target.closest('a, button, input, select, textarea, label, summary, dialog, [role="button"], [contenteditable]')) return;
      const card = event.target.closest(CARD);
      throwBall(self, [event.clientX, event.clientY], card && (() => add(card, 0.15)));
    };

    function stop() {
      clearInterval(growth);
      observer.disconnect();
      document.removeEventListener('scroll', onScroll, true);
      removeEventListener('resize', schedule);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('click', onClick);
      if (frame) cancelAnimationFrame(frame);
      page.remove();
      if (scene?.page === page) scene = null;
    }

    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    addEventListener('resize', schedule);
    document.addEventListener('pointerover', onOver);
    document.addEventListener('click', onClick);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open'] });
    const self = { page, fx, front, fall, add, nodes, drawn, elves, depth, gifted, schedule, fresh: true, alive: () => mine === generation && front.contains(fx) };
    scene = self;
    schedule();
  }

  const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const visibleCards = minLevel => [...document.querySelectorAll(CARD)].filter(card => {
    const rect = card.getBoundingClientRect();
    return rect.width > 160 && rect.top > 90 && rect.top < innerHeight - 60
      && (depth.get(card.dataset.prUrl) ?? 0) >= minLevel && !card.classList.contains('xm-busy');
  });

  // A gust crosses the window and blows the snow off a few cards.
  function gust({ fx, fall }) {
    const streaks = Array.from({ length: 26 }, () =>
      `<i class="xm-streak" style="top:${(Math.random() * 100).toFixed(1)}%;--w:${(30 + Math.random() * 70).toFixed(0)}px;--t:${(1 + Math.random() * 0.9).toFixed(2)}s;--delay:${(Math.random() * 0.8).toFixed(2)}s"></i>`).join('');
    const wind = document.createElement('div');
    wind.innerHTML = streaks;
    fx.append(wind);
    setTimeout(() => wind.remove(), 3_000);
    const cards = visibleCards(0.3);
    for (let i = 0; i < 3 && cards.length; i += 1) {
      const card = cards.splice(Math.floor(Math.random() * cards.length), 1)[0];
      setTimeout(() => fall(card, { wind: 1 }), 250 + i * 220);
    }
    return 3_000;
  }

  const waitingForGift = () => visibleCards(0).filter(card => card.classList.contains('ready') && !gifted.has(card.dataset.prUrl));

  function drop(fx, card, from, onLanded) {
    const rect = card.getBoundingClientRect();
    const level = depth.get(card.dataset.prUrl) ?? 0;
    const to = [rect.left + rect.width - 44, rect.top - 22 - (level < 0.04 ? -1 : (3 + level * 12) * 0.6)];
    const gift = document.createElement('div');
    gift.className = 'xm-gift-at';
    gift.innerHTML = GIFT(TINTS[Math.abs(hash(card.dataset.prUrl)) % TINTS.length]);
    fx.append(gift);
    const fallen = gift.animate([
      { transform: `translate(${from[0].toFixed(0)}px,${from[1].toFixed(0)}px) rotate(-25deg)` },
      { transform: `translate(${((from[0] + to[0]) / 2).toFixed(0)}px,${((from[1] * 2 + to[1]) / 3).toFixed(0)}px) rotate(10deg)`, offset: 0.45 },
      { transform: `translate(${to[0].toFixed(0)}px,${(to[1] - 4).toFixed(0)}px) rotate(-4deg)`, offset: 0.9 },
      { transform: `translate(${to[0].toFixed(0)}px,${to[1].toFixed(0)}px) rotate(0)` },
    ], { duration: 1_100, easing: 'cubic-bezier(.4, 0, .9, .7)', fill: 'forwards' });
    fallen.onfinish = () => { onLanded(); requestAnimationFrame(() => gift.remove()); };
  }

  // The sleigh crosses the sky from right to left, leaving a trail of sparkles, and drops a
  // gift on each card that became ready to merge since it last flew over.
  function sleigh({ fx, alive, schedule }) {
    const node = document.createElement('div');
    node.className = 'xm-flight';
    node.innerHTML = SLEIGH;
    fx.append(node);
    const width = 182;
    const duration = 11_000;
    const base = Math.max(110, innerHeight * (0.14 + Math.random() * 0.16));
    const rise = 40 + Math.random() * 50;
    const began = performance.now();
    const deliveries = waitingForGift()
      .map(card => ({ card, at: card.getBoundingClientRect().right - 32 }))
      .filter(({ card }) => card.getBoundingClientRect().top > base + 60);
    let sparkled = 0;
    const step = now => {
      const t = (now - began) / duration;
      if (t >= 1 || !alive()) { node.remove(); return; }
      const x = innerWidth + 40 - t * (innerWidth + width + 80);
      const y = base - Math.sin(t * Math.PI) * rise + Math.sin(t * 18) * 3;
      while (deliveries.length && x + 158 <= Math.max(...deliveries.map(d => d.at))) {
        const index = deliveries.reduce((best, d, i) => (d.at > deliveries[best].at ? i : best), 0);
        const { card } = deliveries.splice(index, 1)[0];
        if (card.isConnected && !calmMotion()) {
          drop(fx, card, [x + 150, y + 22], () => { gifted.add(card.dataset.prUrl); schedule(); });
        } else {
          gifted.add(card.dataset.prUrl);
          schedule();
        }
      }
      node.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(Math.cos(t * Math.PI) * -4).toFixed(2)}deg)`;
      if (now - sparkled > 70) {
        sparkled = now;
        const spark = document.createElement('i');
        spark.className = 'xm-spark';
        spark.style.cssText = `left:${(x + 170 + Math.random() * 10).toFixed(0)}px;top:${(y + 46 + Math.random() * 8).toFixed(0)}px;--s:${(1.5 + Math.random() * 2.5).toFixed(1)}px`;
        fx.append(spark);
        setTimeout(() => spark.remove(), 1_400);
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return duration;
  }

  // An elf climbs onto a card and shovels its snow off, from one end to the other.
  function shovel({ page, fx, nodes, elves, depth: levels, schedule, alive }) {
    const card = pick(visibleCards(0.25));
    const cap = card && nodes.get(card);
    if (!cap) return 0;
    const rect = card.getBoundingClientRect();
    const pace = 70;
    const duration = Math.max(3_000, (rect.width - 40) / pace * 1_000);
    const elf = document.createElement('div');
    elf.className = 'xm-elf-at';
    elf.innerHTML = ELF;
    elf.hidden = true;
    page.append(elf);
    elves.set(card, elf);
    schedule();
    card.classList.add('xm-busy');
    const travel = rect.width - 40;
    elf.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${travel}px)` }], { duration, easing: 'linear', fill: 'forwards' });
    cap.animate([{ clipPath: 'inset(-40px -40px -40px 0)' }, { clipPath: `inset(-40px -40px -40px ${travel + 14}px)` }],
      { duration, easing: 'linear', fill: 'forwards' });
    const level = levels.get(card.dataset.prUrl) ?? 0.5;
    const flings = setInterval(() => {
      if (!alive() || !elf.isConnected) return clearInterval(flings);
      if (elf.hidden) return;
      const at = elf.getBoundingClientRect();
      burst(fx, Array.from({ length: 4 + Math.round(level * 4) }, () => ({
        x: at.left + 36, y: at.top + 30, s: 2 + Math.random() * 3,
        dx: 30 + Math.random() * 50, dy: -10 - Math.random() * 25 + 60, t: 0.6 + Math.random() * 0.4,
      })));
    }, 380);
    setTimeout(() => {
      clearInterval(flings);
      levels.set(card.dataset.prUrl, 0);
      card.classList.remove('xm-busy');
      cap.getAnimations().forEach(animation => animation.cancel());
      elves.delete(card);
      elf.classList.add('done');
      schedule();
      setTimeout(() => elf.remove(), 700);
    }, duration);
    return duration + 700;
  }

  function throwBall({ front, fx, alive }, to, onLanded) {
    const snowman = front.querySelector('.xm-snowman');
    if (!snowman) return false;
    snowman.classList.remove('throw');
    void snowman.getBoundingClientRect();
    snowman.classList.add('throw');
    const hand = snowman.getBoundingClientRect();
    const from = [hand.right - 6, hand.top + hand.height * 0.48];
    const peak = Math.max(10, Math.min(from[1], to[1]) - 80 - Math.random() * 60);
    const ball = document.createElement('i');
    ball.className = 'xm-ball';
    fx.append(ball);
    const frames = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const x = from[0] + (to[0] - from[0]) * t;
      const y = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * peak + t ** 2 * to[1];
      return { transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)` };
    });
    const flight = ball.animate(frames, { duration: 1_000, delay: 350, easing: 'linear', fill: 'both' });
    flight.onfinish = () => {
      ball.remove();
      if (!alive()) return;
      burst(fx, Array.from({ length: 12 }, () => ({
        x: to[0], y: to[1], s: 2 + Math.random() * 3,
        dx: (Math.random() - 0.5) * 60, dy: -10 + Math.random() * 30, t: 0.5 + Math.random() * 0.4,
      })));
      onLanded?.();
    };
    return true;
  }

  // The snowman at the bottom of the window throws a snowball onto a card's pile.
  function snowball(scene) {
    const card = pick(visibleCards(0));
    if (!card) return 0;
    const rect = card.getBoundingClientRect();
    const to = [rect.left + rect.width * (0.25 + Math.random() * 0.5), rect.top - 6];
    return throwBall(scene, to, () => scene.add(card, 0.3)) ? 1_600 : 0;
  }

  const EVENTS = [[sleigh, 3], [shovel, 5], [snowball, 2], [gust, 2]];
  let last = null;
  function ambient() {
    if (!scene?.alive()) return;
    const plate = document.querySelector('.card.action:not(.snoozed)');
    // Santa comes first when something is on your plate, and keeps coming back more often while it is.
    if (scene.fresh && document.querySelector(CARD)) {
      scene.fresh = false;
      if (plate && sleigh(scene)) { last = sleigh; return; }
    }
    const pool = EVENTS.filter(([event]) => event !== last)
      .map(([event, weight]) => [event, event === sleigh ? weight + (waitingForGift().length ? 6 : 0) + (plate ? 3 : 0) : weight]);
    let roll = Math.random() * pool.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [event, weight] of pool) {
      roll -= weight;
      if (roll <= 0) {
        last = event;
        if (!event(scene)) gust(scene);
        return;
      }
    }
  }

  PRRadarTheme.register({
    front: () => `<div class="xm-fx"></div>${PILE}${SNOWMAN}${flakes({ seed: 1225, count: 12, className: 'xm-near', size: [4, 7], duration: [11, 18] })}`,
    back: () => `${FOREST}${GROUND}${flakes({ seed: 2412, count: 90, className: 'xm-flake', size: [1.6, 4], duration: [9, 22] })}`,
    mount: start,
    ambient,
    every: [18_000, 35_000],
  });
})();
