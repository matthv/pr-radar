'use strict';

(() => {
  const CARD = '.card[data-pr-url]';
  const TINTS = ['--ny-champagne', '--ny-gold', '--ny-pink', '--ny-plum', '--ny-silver', '--ny-sky'];
  const GROWTH_PER_SECOND = 1 / 180;
  const FINALE_CHANCE = 1 / 3;
  const HEAP_HEIGHT = 15;
  const FLUTE_HEIGHT = 22;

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
  const between = (min, max) => min + Math.random() * (max - min);
  const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const palette = () => {
    const style = getComputedStyle(document.documentElement);
    return TINTS.map(name => style.getPropertyValue(name).trim());
  };

  // Put on in December to have a look, it already announces the year to come.
  const newYear = (now = new Date()) => now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0);

  const LANDMARKS = [[1174, 1246], [1380, 1560]];
  function city() {
    const width = 2400;
    const height = 300;
    const random = seeded(2027);
    const row = (layer, min, max, lights) => {
      let walls = '';
      const windows = ['', '', ''];
      for (let x = 0; x < width;) {
        const w = 46 + random() * 60;
        const h = min + random() * (max - min);
        const top = height - h;
        walls += `M${x.toFixed(0)} ${height}V${top.toFixed(0)}h${w.toFixed(0)}V${height}Z`;
        if (random() > 0.6) walls += `M${(x + w / 2 - 1.5).toFixed(1)} ${top.toFixed(0)}v-22h3v22Z`;
        for (let wy = top + 12; lights && wy < height - 14; wy += 15) {
          for (let wx = x + 9; wx < x + w - 12; wx += 13) {
            if (random() < 0.34 && !LANDMARKS.some(([from, to]) => wx > from - 8 && wx < to + 3)) windows[Math.floor(random() * 3)] += `M${wx.toFixed(0)} ${wy.toFixed(0)}h5v7h-5Z`;
          }
        }
        x += w + (random() > 0.7 ? 10 : 0);
      }
      return `<path class="${layer}" d="${walls}"/>`
        + (lights ? `<path class="lit" d="${windows[0]}"/><path class="lit blink" d="${windows[1]}"/><path class="lit blink late" d="${windows[2]}"/>` : '');
    };
    const clock = '<path class="near" d="M1174 300V92L1210 40 1246 92V300Z"/><circle class="dial" cx="1210" cy="118" r="25"/>'
      + '<g class="ny-clock"><path class="hand" data-hand="hour" d="M1210 118V106"/><path class="hand" data-hand="minute" d="M1210 118V99"/></g>';
    const sign = '<path class="near" d="M1380 300V150h180V300Z"/><path class="mast" d="M1405 150v-14M1470 150v-14M1535 150v-14M1396 136h148"/>'
      + `<text class="year" x="1471" y="130">${newYear()}</text>`;
    return `<svg class="ny-city" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMax slice">`
      + `${row('far', 90, 210, false)}${row('near', 40, 130, true)}${clock}${sign}</svg>`;
  }

  const FLUTE = '<svg class="ny-flute" viewBox="0 0 15 30" width="11" height="22">'
    + '<path class="glass" d="M3 1h9l-.8 13q-.4 4-3.7 4t-3.7-4Z"/><path class="wine" d="M3.7 5h7.6l-.6 9q-.3 3.2-3.2 3.2T4.3 14Z"/>'
    + '<circle class="bubble" cx="6" cy="14.5" r=".7" style="--delay:0s"/><circle class="bubble" cx="8.8" cy="15" r=".6" style="--delay:-.7s"/><circle class="bubble" cx="7.4" cy="15.5" r=".5" style="--delay:-1.2s"/>'
    + '<path class="stem" d="M7.5 18v10M3.6 29h7.8"/></svg>';

  const BUCKET = '<svg class="ny-bucket" viewBox="0 0 66 88">'
    + '<g class="bottle"><path class="glassware" d="M21.5 14h9v13q0 5 4 9 2.5 3 2.5 8V74h-22V44q0-5 2.5-8 4-4 4-9Z"/>'
    + '<path class="foil" d="M21 8.5q5-2.5 10 0V26H21Z"/><rect class="label" x="17" y="45" width="18" height="10" rx="1"/></g>'
    + '<path class="ice" d="M9 55l8-4 5 7-7 5ZM35 52l8 1 1 8-9 1ZM22 56l8-2 4 7-9 3Z"/>'
    + '<path class="pail" d="M5 58h43l-5 27q-.4 3-4 3H14q-3.6 0-4-3Z"/><rect class="pail" x="3" y="56" width="47" height="5" rx="2.5"/><path class="shine" d="M12 64h5l2.5 20h-4Z"/>'
    + '<g class="ny-flute" transform="translate(51 57)"><path class="glass" d="M3 1h9l-.8 13q-.4 4-3.7 4t-3.7-4Z"/><path class="wine" d="M3.7 5h7.6l-.6 9q-.3 3.2-3.2 3.2T4.3 14Z"/><path class="stem" d="M7.5 18v10M3.6 29h7.8"/></g></svg>';

  // One canvas per layer: the loop runs only while something is in the air.
  function sparks(canvas) {
    const ctx = canvas.getContext('2d');
    let live = [];
    let frame = 0;
    let before = 0;

    function draw(p) {
      const left = 1 - p.age / p.life;
      ctx.globalAlpha = Math.max(0, Math.min(1, left * (p.fade ?? 1.6))) * (p.alpha ?? 1);
      ctx.fillStyle = ctx.strokeStyle = p.color;
      if (p.kind === 'paper') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.turn);
        ctx.scale(1, Math.cos(p.age * p.spin));
        ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
        ctx.restore();
      } else if (p.kind === 'dot') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, 7);
        ctx.fill();
      } else {
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * p.tail, p.y - p.vy * p.tail);
        ctx.stroke();
      }
    }

    function tick(now) {
      if (!canvas.isConnected) return;
      const dt = Math.min(0.05, (now - before) / 1_000);
      before = now;
      const ratio = devicePixelRatio || 1;
      const width = Math.round(innerWidth * ratio);
      const height = Math.round(innerHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.lineCap = 'round';
      const current = live;
      live = [];
      for (const p of current) {
        p.age += dt;
        if (p.age >= p.life) { p.onEnd?.(); continue; }
        if (p.age >= 0) {
          if (p.to && p.age < p.hold) {
            const pull = 1 - Math.exp(-dt * 7);
            p.x += (p.to[0] - p.x) * pull;
            p.y += (p.to[1] - p.y) * pull;
          } else {
            const drag = Math.exp(-dt * p.drag);
            p.vx *= drag;
            p.vy = p.vy * drag + p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
          }
          draw(p);
        }
        live.push(p);
      }
      ctx.globalAlpha = 1;
      frame = live.length ? requestAnimationFrame(tick) : 0;
    }

    // A hidden tab gets no frame: what is sent then would pile up and play all at once on return.
    return particles => {
      if (document.hidden) return;
      live.push(...particles);
      if (!frame && live.length) {
        before = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
  }

  const paper = (x, y, vx, vy, color, life = between(1.1, 2)) => ({
    kind: 'paper', x, y, vx, vy, color, life, age: 0, size: between(2, 3.6), drag: 1.8, gravity: 260,
    turn: Math.random() * 7, spin: between(5, 13),
  });

  function burst(emit, x, y, { count = 70, power = 230, alpha = 1 } = {}) {
    const colors = palette();
    const main = pick(colors);
    const second = pick(colors);
    const shape = pick(['peony', 'ring', 'willow']);
    emit(Array.from({ length: count }, (_, i) => {
      const angle = i / count * Math.PI * 2 + Math.random() * 0.1;
      const speed = power * (shape === 'ring' ? (i % 3 ? 1 : 0.45) : Math.sqrt(Math.random()) * 1.1);
      return {
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, color: i % 3 ? main : second,
        age: 0, life: between(0.9, 1.4) * (shape === 'willow' ? 1.5 : 1), size: between(1.4, 2.4),
        tail: shape === 'willow' ? 0.12 : 0.06, drag: 1.9, gravity: shape === 'willow' ? 110 : 60, alpha,
      };
    }));
  }

  function rocket(emit, from, to, options, onBurst) {
    const flight = between(0.6, 0.85);
    emit([{
      x: from[0], y: from[1], vx: (to[0] - from[0]) / flight, vy: (to[1] - from[1]) / flight,
      color: palette()[1], age: -(options?.delay ?? 0), life: flight, fade: 6, size: 2, tail: 0.05, drag: 0, gravity: 0,
      onEnd: () => { burst(emit, ...to, options); onBurst?.(); },
    }]);
  }

  // Confetti lies on each card's top edge, over the gap above it so it never hides what the
  // card says. The amount is kept per PR, so a board refresh redrawing the cards keeps it.
  const amounts = new Map();
  // A card ready to merge carries a flute. One that becomes ready while the page is open is
  // served by the next cork.
  const served = new Set();
  const known = new Set();
  let generation = 0;
  let scene = null;

  function heap(width, level, seed) {
    const random = seeded(seed);
    const count = Math.round(width / 9 * level);
    return Array.from({ length: count }, () => {
      const x = 8 + random() * (width - 16);
      const y = 13 - random() ** 2 * (3 + level * 7);
      const tint = `var(${TINTS[Math.floor(random() * TINTS.length)]})`;
      const turn = (random() * 180).toFixed(0);
      const shape = random();
      if (shape > 0.93) return `<path class="curl" style="stroke:${tint}" d="M${x.toFixed(1)} 13q2-7 5-3t5-2 5 3"/>`;
      if (shape > 0.7) return `<circle style="fill:${tint}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.9"/>`;
      return `<rect style="fill:${tint}" x="${(x - 2.8).toFixed(1)}" y="${(y - 1.4).toFixed(1)}" width="5.6" height="2.8" rx=".5" transform="rotate(${turn} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    }).join('');
  }

  function setClock(back) {
    const now = new Date();
    const turns = { hour: (now.getHours() % 12 + now.getMinutes() / 60) * 30, minute: now.getMinutes() * 6 };
    for (const hand of back.querySelectorAll('[data-hand]')) {
      hand.setAttribute('transform', `rotate(${turns[hand.dataset.hand]} 1210 118)`);
    }
  }

  function start({ front, back }) {
    const canvas = front.querySelector('.ny-fx');
    const sky = back.querySelector('.ny-sky');
    if (!canvas || !sky) return;
    const mine = ++generation;
    const page = document.createElement('div');
    page.className = 'ny-page';
    page.setAttribute('aria-hidden', 'true');
    document.body.append(page);
    const near = sparks(canvas);
    const far = sparks(sky);
    const heaps = new WeakMap();
    const flutes = new WeakMap();
    const clips = new WeakMap();
    const alive = () => mine === generation && front.contains(canvas);
    let frame = 0;

    const clipping = element => {
      if (!clips.has(element)) {
        const { overflowX, overflowY } = getComputedStyle(element);
        clips.set(element, overflowX !== 'visible' || overflowY !== 'visible');
      }
      return clips.get(element);
    };
    const clipOf = card => {
      const clip = { top: -Infinity, bottom: Infinity, left: -Infinity, right: Infinity };
      for (let parent = card.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (!clipping(parent)) continue;
        const box = parent.getBoundingClientRect();
        // The kanban's column names stick to the top of its scroll, and the cards pass under them.
        const head = parent.querySelector('.kb-head')?.getBoundingClientRect().bottom ?? -Infinity;
        clip.top = Math.max(clip.top, box.top, head + HEAP_HEIGHT);
        clip.bottom = Math.min(clip.bottom, box.bottom);
        clip.left = Math.max(clip.left, box.left);
        clip.right = Math.min(clip.right, box.right);
      }
      return clip;
    };

    function sync() {
      frame = 0;
      if (!alive()) return stop();
      const seen = new Set();
      for (const card of document.querySelectorAll(CARD)) {
        // A view that is not on screen keeps its old cards, whose state may be out of date.
        if (!card.getClientRects().length) continue;
        const key = card.dataset.prUrl;
        if (!amounts.has(key)) amounts.set(key, between(0.35, 0.75));
        const level = amounts.get(key);
        const rect = card.getBoundingClientRect();
        const clip = clipOf(card);
        const hidden = rect.width < 40 || rect.top < clip.top || rect.top > clip.bottom
          || rect.left < clip.left - 1 || rect.right > clip.right + 1;
        let node = heaps.get(card);
        if (!node) {
          node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          node.classList.add('ny-heap');
          node.setAttribute('height', HEAP_HEIGHT);
          heaps.set(card, node);
        }
        if (!node.isConnected) page.append(node);
        seen.add(node);
        node.toggleAttribute('hidden', hidden);
        const bucket = `${Math.round(rect.width)}|${Math.round(level * 16)}`;
        if (!hidden && node.dataset.bucket !== bucket) {
          node.dataset.bucket = bucket;
          node.setAttribute('width', rect.width);
          node.innerHTML = heap(rect.width, level, hash(key));
        }
        node.style.transform = `translate(${(rect.left + scrollX).toFixed(1)}px,${(rect.top + scrollY - HEAP_HEIGHT).toFixed(1)}px)`;

        const ready = card.classList.contains('ready');
        if (!known.has(key)) {
          known.add(key);
          if (ready) served.add(key);
        }
        if (ready && calmMotion()) served.add(key);
        if (!ready) served.delete(key);
        if (!served.has(key)) {
          flutes.delete(card);
          continue;
        }
        let flute = flutes.get(card);
        if (!flute) {
          flute = document.createElement('div');
          flute.className = 'ny-flute-at';
          flute.innerHTML = FLUTE;
          flutes.set(card, flute);
        }
        if (!flute.isConnected) page.append(flute);
        seen.add(flute);
        flute.toggleAttribute('hidden', hidden || rect.top < clip.top + FLUTE_HEIGHT - HEAP_HEIGHT);
        flute.style.transform = `translate(${(rect.right + scrollX - 40).toFixed(1)}px,${(rect.top + scrollY - FLUTE_HEIGHT).toFixed(1)}px)`;
      }
      for (const node of [...page.children]) if (!seen.has(node)) node.remove();
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    const onScroll = event => { if (event.target !== document) schedule(); };

    function scatter(card) {
      const key = card.dataset.prUrl;
      const level = amounts.get(key) ?? 0;
      if (level < 0.1) return;
      amounts.set(key, 0);
      const rect = card.getBoundingClientRect();
      if (!calmMotion() && !heaps.get(card)?.hasAttribute('hidden')) {
        const colors = palette();
        near(Array.from({ length: Math.round(rect.width / 14 * level) + 6 }, () =>
          paper(between(rect.left + 8, rect.right - 8), rect.top - 4, between(-70, 70), between(-210, -70), pick(colors), between(0.7, 1.2))));
      }
      schedule();
    }
    function sprinkle(card, amount) {
      const key = card.dataset.prUrl;
      amounts.set(key, Math.min(1, (amounts.get(key) ?? 0) + amount));
      schedule();
    }

    const onOver = event => {
      const card = event.target.closest?.(CARD);
      if (!card || card.contains(event.relatedTarget)) return;
      scatter(card);
      setTimeout(schedule, 200);
    };
    const onClick = event => {
      if (calmMotion() || event.button !== 0 || !getSelection().isCollapsed) return;
      if (event.target.closest('a, button, input, select, textarea, label, summary, dialog, [role="button"], [contenteditable]')) return;
      const { clientX: x, clientY: y } = event;
      rocket(near, [x + between(-60, 60), innerHeight], [x, y], { count: 44, power: 170 });
    };
    const growth = setInterval(() => {
      if (!alive()) return stop();
      for (const [key, level] of amounts) amounts.set(key, Math.min(1, level + GROWTH_PER_SECOND * 5));
      setClock(back);
      schedule();
    }, 5_000);
    const observer = new MutationObserver(schedule);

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
    scene = { page, front, near, far, sprinkle, schedule, alive, fresh: true };
    setClock(back);
    schedule();
  }

  const visibleCards = () => [...document.querySelectorAll(CARD)].filter(card => {
    const rect = card.getBoundingClientRect();
    return rect.width > 160 && rect.top > 110 && rect.top < innerHeight - 60;
  });
  const waitingForFlute = () => visibleCards().filter(card => card.classList.contains('ready') && !served.has(card.dataset.prUrl));

  // Most of the show stays behind the cards; one rocket in three passes in front, fainter.
  function fireworks(show) {
    const { near, far, alive } = show;
    for (let i = 0; i < 9; i += 1) {
      const x = between(0.06, 0.94) * innerWidth;
      const to = [x, between(0.14, 0.6) * innerHeight];
      const front = i % 3 === 0;
      rocket(front ? near : far, [x + between(-80, 80), innerHeight], to,
        { delay: i * 0.45 + Math.random() * 0.3, count: front ? 50 : 90, power: front ? 170 : 270, alpha: front ? 0.75 : 1 });
    }
    if (Math.random() < FINALE_CHANCE) setTimeout(() => { if (alive() && !calmMotion()) writeYear(show); }, 5_000);
    return true;
  }

  // The year written in sparks, thin enough to read the cards through, for three seconds.
  function writeYear({ near }) {
    const text = String(newYear());
    const sheet = document.createElement('canvas');
    const width = sheet.width = Math.round(Math.min(620, innerWidth * 0.7));
    const height = sheet.height = Math.round(width * 0.4);
    const ctx = sheet.getContext('2d', { willReadFrequently: true });
    ctx.font = `800 ${Math.round(width * 0.4)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height / 2);
    const { data } = ctx.getImageData(0, 0, width, height);
    const left = (innerWidth - width) / 2;
    const top = innerHeight * 0.42 - height / 2;
    const colors = palette().slice(1, 4);
    const step = 9;
    const dots = [];
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        if (data[(y * width + x) * 4 + 3] < 128) continue;
        dots.push({
          kind: 'dot', x: innerWidth / 2, y: innerHeight * 0.42, to: [left + x, top + y], hold: between(2.4, 2.9),
          vx: between(-40, 40), vy: between(-30, 20), color: colors[Math.floor(x / width * colors.length)],
          age: 0, life: between(3.4, 4), fade: 4, size: between(1.5, 2.3), drag: 0.6, gravity: 160,
        });
      }
    }
    rocket(near, [innerWidth / 2, innerHeight], [innerWidth / 2, innerHeight * 0.42], { count: 40, power: 260 }, () => near(dots));
    return true;
  }

  // The bottle pops: its cork lands on a card, first the ones waiting for their flute.
  function toast({ front, near, sprinkle, schedule, alive }) {
    const card = waitingForFlute()[0] ?? pick(visibleCards());
    const bucket = front.querySelector('.ny-bucket');
    if (!card || !bucket) return false;
    bucket.classList.remove('pop');
    void bucket.getBoundingClientRect();
    bucket.classList.add('pop');
    const box = bucket.getBoundingClientRect();
    const from = [box.left + box.width * 0.39, box.top + box.height * 0.08];
    const rect = card.getBoundingClientRect();
    const to = [rect.right - 33, rect.top - 6];
    const peak = Math.max(20, Math.min(from[1], to[1]) - 160);
    const cork = document.createElement('i');
    cork.className = 'ny-cork';
    front.append(cork);
    const frames = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      const x = from[0] + (to[0] - from[0]) * t;
      const y = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * peak + t ** 2 * to[1];
      return { transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(t * 900).toFixed(0)}deg)` };
    });
    setTimeout(() => {
      if (!alive()) return;
      const [champagne, gold] = palette();
      near(Array.from({ length: 34 }, () => ({
        kind: 'dot', x: from[0], y: from[1], vx: between(-60, 90), vy: between(-330, -120), color: pick([champagne, gold]),
        age: -Math.random() * 0.35, life: between(0.7, 1.2), size: between(1.2, 2.8), drag: 0.8, gravity: 520,
      })));
    }, 350);
    cork.animate(frames, { duration: 1_200, delay: 350, easing: 'linear', fill: 'both' }).onfinish = () => {
      cork.remove();
      if (!alive() || !card.isConnected) return;
      if (card.classList.contains('ready')) served.add(card.dataset.prUrl);
      const colors = palette();
      near(Array.from({ length: 26 }, () => paper(to[0], to[1], between(-150, 150), between(-240, -60), pick(colors))));
      sprinkle(card, 0.3);
      schedule();
    };
    return true;
  }

  // Two party poppers go off from the bottom corners.
  function poppers({ near, sprinkle }) {
    const colors = palette();
    for (const side of [0, 1]) {
      near(Array.from({ length: 46 }, () => ({
        ...paper(side ? innerWidth : 0, innerHeight - 40, (side ? -1 : 1) * between(150, 900), between(-1_250, -500), pick(colors), between(2, 3.2)),
        age: -side * 0.35 - Math.random() * 0.12, gravity: 420,
      })));
    }
    setTimeout(() => visibleCards().forEach(card => sprinkle(card, 0.2)), 1_800);
    return true;
  }

  const EVENTS = [[fireworks, 5], [toast, 4], [poppers, 2]];
  let last = null;
  function ambient() {
    if (document.hidden || !scene?.alive()) return;
    if (scene.fresh) {
      scene.fresh = false;
      writeYear(scene);
      return;
    }
    const waiting = waitingForFlute().length > 0;
    const pool = EVENTS.filter(([event]) => event !== last || (waiting && event === toast))
      .map(([event, weight]) => [event, event === toast && waiting ? weight + 12 : weight]);
    let roll = Math.random() * pool.reduce((sum, [, weight]) => sum + weight, 0);
    const [event] = pool.find(([, weight]) => (roll -= weight) <= 0) ?? pool[0];
    last = event;
    if (!event(scene)) fireworks(scene);
  }

  PRRadarTheme.register({
    front: () => `<canvas class="ny-fx"></canvas>${BUCKET}`,
    back: () => `<canvas class="ny-sky"></canvas>${city()}`,
    mount: start,
    ambient,
    every: [18_000, 35_000],
  });
})();
