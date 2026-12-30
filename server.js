const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8000;
const HTML_PATH = path.join(__dirname, 'game.html');
const htmlBuf = fs.readFileSync(HTML_PATH);

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  if (url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache'
  });
  res.end(htmlBuf);
});

const wss = new WebSocketServer({ server });

// World constants
const WORLD_W = 400;
const PW = 24;
const PH = 36;
const ROPE = 148;
const MIN_ROPE = 22;

// Level 1: [x, y, width, isCheckpointLantern]
const plats = [[0, 2000, WORLD_W, 1]];
const xs = [60, 200, 90, 240, 140, 20, 170, 270, 130, 30, 180, 260, 100, 10, 150, 250, 120, 40, 200, 280, 160, 60];
xs.forEach((x, i) => {
  const cp = (i + 1) % 6 === 0;
  plats.push([cp ? 60 : x, 2000 - (i + 1) * 80, cp ? 280 : 120, cp ? 1 : 0]);
});
const topY = 2000 - (xs.length + 1) * 80;
plats.push([40, topY, 320, 1]);

const socks = [null, null];
let P;
let rope = ROPE;
let check = 0;
let won = false;
let falls = 0;
let hearts = 0;
let kisses = 0;
let hugs = 0;
let startTime = 0;
let endTime = 0;
let evId = 0;
let lastEv = null; // { id, type, who, x, y, note }
let waitingAt = -1;
let action = null; // { type: 'kiss' | 'hug', timer, dur, midX, midY, face }

function emit(type, who = -1, x = 0, y = 0, note = '') {
  evId++;
  lastEv = { id: evId, type, who, x, y, note };
}

function makePlayer(n, x, y, w, keepInput) {
  return {
    x: x + w / 2 - 42 + n * 64,
    y: y - PH,
    vx: 0,
    vy: 0,
    g: true,
    coy: 0,
    grip: false,
    face: n === 0 ? 1 : -1,
    heart: 0,
    wave: 0,
    blush: 0,
    swing: false,
    in: keepInput || { l: 0, r: 0, j: 0, g: 0 },
    was: false
  };
}

function reset(i) {
  check = i;
  rope = ROPE;
  waitingAt = -1;
  action = null;
  const [x, y, w] = plats[i];
  P = [0, 1].map((n) => makePlayer(n, x, y, w, P && P[n].in));
}

function restart() {
  falls = 0;
  hearts = 0;
  kisses = 0;
  hugs = 0;
  won = false;
  startTime = 0;
  endTime = 0;
  lastEv = null;
  reset(0);
  emit('start', -1, WORLD_W / 2, plats[0][1]);
}

restart();

function resolvePlatforms(p, beforeY) {
  if (p.vy < 0) return false;
  for (const [x, y, w] of plats) {
    if (p.x + PW > x && p.x < x + w && beforeY <= y + 2 && p.y + PH >= y) {
      const landedHard = !p.g && p.vy > 220;
      p.y = y - PH;
      p.vy = 0;
      p.g = true;
      return landedHard;
    }
  }
  return false;
}

function triggerKiss(who) {
  if (action && action.type === 'kiss' && action.timer > 0.4) return;
  const [a, b] = P;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const dy = Math.abs(b.y - a.y);
  if (dist > 135 || dy > 65) {
    emit('far', who, P[who].x + PW / 2, P[who].y - 12, 'kiss');
    return;
  }
  // Bring them together gracefully on the midpoint
  const midX = Math.max(40, Math.min(WORLD_W - 40, (a.x + b.x) / 2 + PW / 2));
  const midY = Math.max(a.y, b.y);
  const face = a.x <= b.x ? 1 : -1;
  a.x = midX - PW / 2 - face * 13;
  b.x = midX - PW / 2 + face * 13;
  a.y = midY;
  b.y = midY;
  a.vx = a.vy = b.vx = b.vy = 0;
  a.face = face;
  b.face = -face;
  a.blush = 3.2;
  b.blush = 3.2;
  action = { type: 'kiss', timer: 2.35, dur: 2.35, midX, midY, face };
  kisses++;
  emit('kiss', who, midX, midY - 6);
}

function triggerHug(who) {
  if (action && action.timer > 0.4) return;
  const [a, b] = P;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const dy = Math.abs(b.y - a.y);
  if (dist > 135 || dy > 65) {
    emit('far', who, P[who].x + PW / 2, P[who].y - 12, 'hug');
    return;
  }
  const midX = Math.max(36, Math.min(WORLD_W - 36, (a.x + b.x) / 2 + PW / 2));
  const midY = Math.max(a.y, b.y);
  const face = a.x <= b.x ? 1 : -1;
  a.x = midX - PW / 2 - face * 9;
  b.x = midX - PW / 2 + face * 9;
  a.y = midY;
  b.y = midY;
  a.vx = a.vy = b.vx = b.vy = 0;
  a.face = face;
  b.face = -face;
  a.blush = 2.6;
  b.blush = 2.6;
  action = { type: 'hug', timer: 1.75, dur: 1.75, midX, midY, face };
  hugs++;
  emit('hug', who, midX, midY - 6);
}

function step(dt) {
  for (const p of P) {
    p.heart = Math.max(0, p.heart - dt);
    p.wave = Math.max(0, p.wave - dt);
    p.blush = Math.max(0, p.blush - dt);
    p.swing = false;
  }

  // While a dip-kiss or hug animation plays, hold the couple in place
  if (action) {
    action.timer -= dt;
    if (action.timer <= 0) {
      action = null;
    }
    return;
  }

  const prevFeet = P.map((p) => p.y + PH);

  // Determine who is dangling on a taut rope for pendulum swing boost & swing-jump
  const dxPre = P[1].x - P[0].x;
  const dyPre = P[1].y - P[0].y;
  const dPre = Math.hypot(dxPre, dyPre);
  const nxPre = dPre > 0.001 ? dxPre / dPre : 0;
  const nyPre = dPre > 0.001 ? dyPre / dPre : 1;

  for (let i = 0; i < 2; i++) {
    const p = P[i];
    const other = P[1 - i];
    const k = p.in;
    const dir = (k.r ? 1 : 0) - (k.l ? 1 : 0);

    p.grip = !!k.g && p.g;
    p.coy = p.g ? 0.12 : Math.max(0, p.coy - dt);
    if (dir) p.face = dir;

    const isDangling = !p.g && dPre > rope * 0.88 && other.y < p.y - 18;
    p.swing = isDangling;

    if (p.grip) {
      p.vx = 0;
      p.vy = 0;
    } else {
      if (p.g) {
        p.vx = dir * 200;
      } else if (isDangling && dir) {
        // Real pendulum tangential push!
        const sgn = i === 0 ? 1 : -1;
        // Tangent pointing roughly rightward when hanging below anchor
        let tx = -nyPre * sgn;
        let ty = nxPre * sgn;
        if (tx < 0) { tx = -tx; ty = -ty; }
        const pump = 420 * dir;
        p.vx += tx * pump * dt;
        p.vy += ty * pump * dt * 0.45;
        // Cap swing speed smoothly
        p.vx = Math.max(-340, Math.min(340, p.vx));
      } else if (dir) {
        p.vx += (dir * 200 - p.vx) * Math.min(1, dt * 5.2);
      } else {
        p.vx *= Math.max(0, 1 - dt * (isDangling ? 0.25 : 1.0));
      }

      // Normal jump or rope-swing vault jump!
      if (k.j && !p.was) {
        if (p.coy > 0) {
          p.vy = -625;
          p.coy = 0;
          p.g = false;
          emit('jump', i, p.x + PW / 2, p.y + PH);
        } else if (isDangling && dPre > rope * 0.9 && p.vy < 180) {
          // Swing launch! Preserves horizontal momentum and vaults up nicely
          p.vy = Math.min(p.vy, -560);
          p.vx *= 1.12;
          p.vx = Math.max(-350, Math.min(350, p.vx));
          emit('jump', i, p.x + PW / 2, p.y + PH, 'swing');
        }
      }
      if (!k.j && p.vy < -250) {
        p.vy = -250;
      }
      p.vy = Math.min(900, p.vy + 1800 * dt);
    }
    p.was = !!k.j;

    p.x = Math.max(0, Math.min(WORLD_W - PW, p.x + p.vx * dt));
    p.y += p.vy * dt;
    p.g = false;

    const landedHard = resolvePlatforms(p, prevFeet[i]);
    if (landedHard) emit('land', i, p.x + PW / 2, p.y + PH);
  }

  // Rope length — only reel in when EXACTLY ONE player holds Grip
  const [a, b] = P;
  if (a.grip !== b.grip) {
    rope = Math.max(MIN_ROPE, rope - 76 * dt);
  } else if (!a.grip && !b.grip) {
    rope = Math.min(ROPE, rope + 190 * dt);
  }

  // Distance constraint with velocity projection for smooth pendulum swing
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);

  if (d > rope && d > 0.0001) {
    const nx = dx / d;
    const ny = dy / d;
    const weight = (p) => (p.grip ? 0 : p.g ? 0.32 : 1);
    const wa = weight(a);
    const wb = weight(b);
    const sum = wa + wb;

    if (sum > 0) {
      const over = d - rope;
      const away = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      for (const [p, wt, s] of [
        [a, wa, 1],
        [b, wb, -1]
      ]) {
        const f = wt / sum;
        p.x += s * nx * over * f;
        p.y += s * ny * over * f;
        if (away > 0) {
          p.vx += s * nx * away * f;
          p.vy += s * ny * away * f;
        }
        p.x = Math.max(0, Math.min(WORLD_W - PW, p.x));
      }
      // Subtle damping on radial snap only, preserves silky tangential swing!
      for (let i = 0; i < 2; i++) {
        if (!P[i].g && P[i].vy >= 0) {
          resolvePlatforms(P[i], prevFeet[i]);
        }
      }
    }
  }

  // Checkpoints & waiting indicator
  let nextWaiting = -1;
  for (let i = check + 1; i < plats.length; i++) {
    const [px, py, pw, cp] = plats[i];
    if (!cp) continue;
    const on0 = P[0].g && Math.abs(P[0].y + PH - py) < 2;
    const on1 = P[1].g && Math.abs(P[1].y + PH - py) < 2;
    if (on0 && on1) {
      check = i;
      if (check === plats.length - 1) {
        won = true;
        endTime = Date.now();
        emit('win', -1, px + pw / 2, py - 24);
      } else {
        emit('cp', -1, px + 19, py - 22);
      }
      nextWaiting = -1;
      break;
    } else if (on0 || on1) {
      nextWaiting = on0 ? 0 : 1;
      break;
    }
  }
  waitingAt = nextWaiting;

  // Fall check (3 platforms below last checkpoint)
  if (!won && P.some((p) => p.y > plats[check][1] + 240)) {
    const fallenIdx = P[0].y > P[1].y ? 0 : 1;
    falls++;
    emit('fall', fallenIdx, P[fallenIdx].x + PW / 2, P[fallenIdx].y);
    reset(check);
  }
}

function pickSlot(reqUrl) {
  let preferred = -1;
  try {
    const u = new URL(reqUrl, 'http://localhost');
    const p = (u.searchParams.get('p') || '').toLowerCase();
    if (p === '0' || p === 'kunal') preferred = 0;
    else if (p === '1' || p === 'jaan') preferred = 1;
  } catch {}

  if (preferred >= 0 && socks[preferred] === null) return preferred;
  return socks.indexOf(null);
}

wss.on('connection', (ws, req) => {
  ws.on('error', () => {});

  const id = pickSlot(req.url || '/');
  if (id < 0) {
    ws.send(JSON.stringify({ full: 1 }));
    return ws.close();
  }

  socks[id] = ws;
  ws.send(JSON.stringify({ id, plats, worldW: WORLD_W, maxRope: ROPE }));

  if (socks.every(Boolean) && !startTime && !won) {
    startTime = Date.now();
  }

  ws.on('message', (m) => {
    let d;
    try {
      d = JSON.parse(m);
    } catch {
      return;
    }
    if (d.heart) {
      P[id].heart = 1.6;
      hearts++;
      emit('heart', id, P[id].x + PW / 2, P[id].y - 6);
    } else if (d.kiss) {
      triggerKiss(id);
    } else if (d.hug) {
      triggerHug(id);
    } else if (d.wave) {
      P[id].wave = 1.6;
      const note = waitingAt === id ? 'Come here!' : P[1 - id].swing ? 'Got you!' : ['Hey!', 'Love you!', 'Look!'][Math.floor(Math.random() * 3)];
      emit('wave', id, P[id].x + PW / 2, P[id].y - 12, note);
    } else if (d.again) {
      if (won) {
        restart();
        startTime = Date.now();
      }
    } else if (typeof d === 'object' && d !== null) {
      P[id].in = {
        l: d.l ? 1 : 0,
        r: d.r ? 1 : 0,
        j: d.j ? 1 : 0,
        g: d.g ? 1 : 0
      };
    }
  });

  ws.on('close', () => {
    if (socks[id] === ws) {
      socks[id] = null;
      P[id].in = { l: 0, r: 0, j: 0, g: 0 };
      P[id].grip = false;
    }
  });
});

setInterval(() => {
  const both = socks.every(Boolean);
  if (both && !won) {
    if (!startTime) startTime = Date.now();
    for (let i = 0; i < 2; i++) step(1 / 60);
  } else {
    for (const p of P) {
      p.heart = Math.max(0, p.heart - 1 / 30);
      p.wave = Math.max(0, p.wave - 1 / 30);
      p.blush = Math.max(0, p.blush - 1 / 30);
    }
    if (action) {
      action.timer -= 1 / 30;
      if (action.timer <= 0) action = null;
    }
  }

  const elapsed = startTime ? Math.floor(((won ? endTime : Date.now()) - startTime) / 1000) : 0;
  const msg = JSON.stringify({
    p: P.map((p) => [
      Math.round(p.x * 10) / 10,
      Math.round(p.y * 10) / 10,
      p.face,
      p.grip ? 1 : 0,
      p.heart > 0 ? 1 : 0,
      p.g ? 1 : 0,
      Math.round(p.vx),
      Math.round(p.vy),
      p.wave > 0 ? 1 : 0,
      p.blush > 0 ? 1 : 0,
      p.swing ? 1 : 0
    ]),
    rope: Math.round(rope * 10) / 10,
    check,
    falls,
    hearts,
    kisses,
    hugs,
    elapsed,
    won,
    both,
    waitingAt,
    action: action ? {
      type: action.type,
      t: Math.round((1 - action.timer / action.dur) * 100) / 100,
      midX: action.midX,
      midY: action.midY,
      face: action.face
    } : null,
    ev: lastEv
  });

  for (const s of socks) {
    if (s && s.readyState === 1) s.send(msg);
  }
}, 1000 / 30);

server.listen(PORT, () => console.log(`Tied to You v3 listening on http://localhost:${PORT}`));
