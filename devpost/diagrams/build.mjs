// Builds the Devpost diagrams as HTML pages, rendered to PNG with headless Chrome.
// usage: node devpost/diagrams/build.mjs   (then render each .html at its own size)
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
// Colours from the Hollowmere_Palette (shared/src/palette.ts).
const INK = '#0b0a14'; // void-black
const PAPER = '#fbf7ec'; // bone-white
const PARCH = '#ecdcb0'; // parchment
const ORANGE = '#f28a1e'; // candle-orange
const AMBER = '#f8b545'; // candle-amber
const CYAN = '#4fe0d6'; // ghostly-cyan
const GLOW = '#a8f0ea'; // ghost-glow
const PLUM = '#7b2f83'; // plum
const LILAC = '#b89ccc'; // lilac-ash
const GREY = '#444a5a'; // slate
const RED = '#c0303a'; // wax-red

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function page(w, h, title, body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#fff;width:${w}px;height:${h}px;overflow:hidden}
svg{display:block;font-family:"Segoe UI",Arial,sans-serif}
.t{font-size:19px;font-weight:600;fill:${INK}}
.s{font-size:15px;fill:${GREY}}
.g{font-size:17px;font-weight:700;fill:${INK};letter-spacing:.3px}
.l{font-size:14px;fill:${INK}}
.h{font-size:28px;font-weight:800;fill:${INK}}
</style></head><body><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
<defs>
<marker id="a" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1 1 L11 6 L1 11" fill="none" stroke="${INK}" stroke-width="1.8"/></marker>
<marker id="ar" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1 1 L11 6 L1 11" fill="none" stroke="${RED}" stroke-width="1.8"/></marker>
<marker id="ap" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1 1 L11 6 L1 11" fill="none" stroke="${PLUM}" stroke-width="1.8"/></marker>
</defs>
<text class="h" x="40" y="52">${esc(title)}</text>
${body}</svg></body></html>`;
}

function group(x, y, w, h, label, dashed = false, fill = 'none') {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="22" fill="${fill}" stroke="${INK}" stroke-width="1.6" ${dashed ? 'stroke-dasharray="8 7"' : ''}/>
<text class="g" x="${x + w / 2}" y="${y + 32}" text-anchor="middle">${esc(label)}</text>`;
}

function box(x, y, w, h, title, sub = '', fill = '#fff') {
  const ty = sub ? y + h / 2 - 4 : y + h / 2 + 7;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${INK}" stroke-width="1.8"/>
<text class="t" x="${x + w / 2}" y="${ty}" text-anchor="middle">${esc(title)}</text>
${sub ? `<text class="s" x="${x + w / 2}" y="${y + h / 2 + 20}" text-anchor="middle">${esc(sub)}</text>` : ''}`;
}

function arrow(pts, label = '', lx, ly, color = INK, anchor = 'middle', dashed = false) {
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ');
  const m = color === RED ? 'ar' : color === PLUM ? 'ap' : 'a';
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" ${dashed ? 'stroke-dasharray="7 6"' : ''} marker-end="url(#${m})"/>
${label ? `<text class="l" x="${lx}" y="${ly}" text-anchor="${anchor}" ${color !== INK ? `fill="${color}"` : ''}>${esc(label)}</text>` : ''}`;
}

const lines = (x, y, arr, cls = 'l', anchor = 'start', gap = 24) =>
  arr.map((t, i) => `<text class="${cls}" x="${x}" y="${y + i * gap}" text-anchor="${anchor}">${esc(t)}</text>`).join('');

// ---------- 1. Architecture ----------
{
  const W = 1820, H = 1020;
  let b = '';

  // Browser
  b += group(40, 90, 560, 720, '1 · Browser tab (one per visitor)');
  b += box(70, 150, 500, 90, 'React UI', 'Summoning, Séance Mirror, chat, People, Members', PAPER);
  b += box(70, 270, 500, 90, 'Phaser 3 world', 'map, avatars, candle flame, fog, ghost path', PAPER);
  b += box(70, 390, 240, 90, 'Movement', 'predicts each step');
  b += box(330, 390, 240, 90, 'Chalkboard', 'Yjs document');
  b += box(70, 510, 500, 90, 'Colyseus client', 'state patches in, moves + messages out', AMBER);
  b += box(70, 630, 500, 90, 'LiveKit client', 'mic, camera, screen · volume by distance');
  b += `<text class="s" x="320" y="775" text-anchor="middle">React and Phaser talk through one event bus</text>`;
  b += arrow([[190, 480], [190, 510]]);
  b += arrow([[450, 480], [450, 510]]);

  // Server
  b += group(680, 90, 560, 720, '2 · World Server (Node 22)');
  b += box(710, 150, 240, 90, 'Sessions + Spaces', 'invite link, no account');
  b += box(970, 150, 240, 90, 'Permissions', 'roles, kick, ban');
  b += box(710, 270, 240, 90, 'Space world', 'authoritative moves');
  b += box(970, 270, 240, 90, 'Whiteboard hub', 'merges Yjs updates');
  b += box(710, 390, 240, 90, 'Chat + rate limits', 'nearby, everyone, DMs');
  b += box(970, 390, 240, 90, 'Media service', 'who hears whom', GLOW);
  b += box(710, 510, 500, 90, 'SpaceRoom (Colyseus)', 'one room per Space · patches every 50 ms', AMBER);
  b += box(710, 650, 500, 90, 'Store', 'Prisma + PostgreSQL, or in memory locally', PARCH);
  b += arrow([[960, 510], [960, 480]], 'handles', 975, 500, INK, 'start');
  b += arrow([[960, 600], [960, 650]]);

  // LiveKit
  b += group(1320, 90, 460, 720, '3 · LiveKit');
  b += box(1350, 390, 400, 90, 'Track subscriptions', 'set by the World Server only');
  b += box(1350, 560, 400, 100, 'LiveKit SFU', 'forwards audio, video, screens', PAPER);
  b += arrow([[1550, 480], [1550, 560]]);
  b += lines(1550, 180, ['Browsers publish their tracks,', 'but each one only receives the', 'tracks the server subscribed it to.'], 's', 'middle', 22);

  // links
  b += arrow([[570, 555], [710, 555]], 'WebSocket', 640, 545);
  b += arrow([[1210, 435], [1350, 435]], 'subscribe /', 1280, 415, PLUM);
  b += `<text class="l" x="1280" y="460" text-anchor="middle" fill="${PLUM}">unsubscribe</text>`;
  b += arrow([[110, 720], [110, 840], [1550, 840], [1550, 660]], 'WebRTC audio and video (join token from the World Server)', 935, 830, PLUM);

  // shared strip
  b += `<rect x="40" y="880" width="1200" height="70" rx="18" fill="#fff" stroke="${INK}" stroke-width="1.6" stroke-dasharray="8 7"/>`;
  b += `<text class="g" x="65" y="922">4 · shared/</text><text class="l" x="190" y="921">movement + pathfinding · proximity rule · permissions + rate limits · map format · palette · protocol</text>`;
  b += `<text class="s" x="1260" y="921">imported by both sides, so they can't disagree</text>`;

  b += `<text class="s" x="${W / 2}" y="${H - 22}" text-anchor="middle" style="font-size:17px">The server decides where everyone is, what they may do, and who can hear whom. The browser predicts, draws and plays the result.</text>`;
  writeFileSync(join(DIR, 'architecture.html'), page(W, H, 'Hollowmere: how it fits together', b));
}

// ---------- 2. Movement: predict, confirm, correct ----------
{
  const cols = [
    ['Keyboard / click', 150],
    ['Movement controller', 420],
    ['Prediction', 690],
    ['Colyseus client', 960],
    ['SpaceRoom', 1230],
    ['Space world', 1500],
  ];
  const W = 1700, H = 1240;
  const X = Object.fromEntries(cols);
  let b = '';
  for (const [n, x] of cols) {
    b += `<line x1="${x}" y1="140" x2="${x}" y2="${H - 90}" stroke="${PLUM}" stroke-width="2"/>`;
    b += `<rect x="${x - 115}" y="90" width="230" height="54" rx="10" fill="${PAPER}" stroke="${PLUM}" stroke-width="1.6"/><text class="t" x="${x}" y="124" text-anchor="middle" style="font-size:17px">${esc(n)}</text>`;
    b += `<rect x="${x - 115}" y="${H - 90}" width="230" height="54" rx="10" fill="${PAPER}" stroke="${PLUM}" stroke-width="1.6"/><text class="t" x="${x}" y="${H - 56}" text-anchor="middle" style="font-size:17px">${esc(n)}</text>`;
  }
  let y = 200;
  const msg = (from, to, text, dashed = false, color = INK) => {
    const x1 = X[from], x2 = X[to];
    const dir = x2 > x1 ? 1 : -1;
    const m = color === RED ? 'ar' : 'a';
    const s = `<path d="M${x1} ${y} L${x2 - dir * 4} ${y}" stroke="${color}" stroke-width="1.8" fill="none" ${dashed ? 'stroke-dasharray="7 6"' : ''} marker-end="url(#${m})"/>
<text class="l" x="${(x1 + x2) / 2}" y="${y - 9}" text-anchor="middle" ${color !== INK ? `fill="${color}"` : ''} style="font-size:15px">${esc(text)}</text>`;
    y += 56;
    return s;
  };
  const self = (who, text) => {
    const x = X[who];
    const k = x > 1400 ? -1 : 1;
    const s = `<path d="M${x} ${y - 12} C${x + k * 60} ${y - 22} ${x + k * 60} ${y + 22} ${x + k * 4} ${y + 12}" stroke="${INK}" stroke-width="1.8" fill="none" marker-end="url(#a)"/>
<text class="l" x="${x + k * 70}" y="${y + 5}" text-anchor="${k > 0 ? 'start' : 'end'}" style="font-size:15px">${esc(text)}</text>`;
    y += 56;
    return s;
  };
  const frame = (x1, x2, y1, y2, tag, label) =>
    `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="none" stroke="${PLUM}" stroke-dasharray="4 4" stroke-width="1.6"/>
<rect x="${x1}" y="${y1}" width="60" height="28" fill="${PAPER}" stroke="${PLUM}" stroke-width="1.4"/><text class="l" x="${x1 + 30}" y="${y1 + 19}" text-anchor="middle" style="font-weight:600">${tag}</text>
<text class="l" x="${(x1 + x2) / 2}" y="${y1 + 20}" text-anchor="middle" style="font-weight:600">${esc(label)}</text>`;

  b += `<text class="s" x="${W / 2}" y="78" text-anchor="middle" style="font-size:16px">Your avatar moves the moment you press a key. The server checks every step and has the final say.</text>`;
  b += msg('Keyboard / click', 'Movement controller', 'arrow / WASD, or a clicked tile (pathfinding)');
  b += self('Movement controller', 'step to the next tile at once');
  b += msg('Movement controller', 'Prediction', 'record step as pending');
  b += msg('Prediction', 'Colyseus client', 'move request');
  b += msg('Colyseus client', 'SpaceRoom', 'move request');
  b += msg('SpaceRoom', 'Space world', 'check the step');
  b += self('Space world', 'walkable? adjacent? ≥ 200 ms since last step?');
  const altTop = y - 22;
  y += 44;
  b += msg('Space world', 'Colyseus client', 'state patch: new tile (every 50 ms)', true);
  b += msg('Colyseus client', 'Prediction', 'tile matches a pending step', true);
  b += self('Prediction', 'confirm it and every step before it');
  const mid = y - 18;
  y += 30;
  b += msg('Space world', 'Colyseus client', 'correction: your real tile (max one per 150 ms)', true, RED);
  b += msg('Colyseus client', 'Prediction', 'reconcile', true, RED);
  b += msg('Prediction', 'Movement controller', 'snap back, cancel the click route', false, RED);
  const altBottom = y - 12;
  b += frame(560, 1630, altTop, altBottom, 'alt', '[step accepted]  /  [step rejected]');
  b += `<line x1="560" y1="${mid}" x2="1630" y2="${mid}" stroke="${PLUM}" stroke-dasharray="4 4" stroke-width="1.6"/>`;
  y += 10;
  b += self('Prediction', 'no answer within 1 s: treat as lost and reconcile');
  b += msg('Space world', 'Colyseus client', 'other visitors\' positions arrive in the same patches', true);
  writeFileSync(join(DIR, 'movement-sequence.html'), page(W, H, 'Moving one tile: predict, confirm, correct', b));
}

// ---------- 3. Who hears whom ----------
{
  const W = 1800, H = 900;
  let b = '';
  // Left: radius picture
  const cx = 360, cy = 470, T = 52; // px per tile
  b += `<text class="g" x="${cx}" y="205" text-anchor="middle">Around you</text>`;
  b += `<circle cx="${cx}" cy="${cy}" r="${4.5 * T}" fill="${GLOW}" fill-opacity="0.35" stroke="${GREY}" stroke-width="1.8" stroke-dasharray="8 7"/>`;
  b += `<circle cx="${cx}" cy="${cy}" r="${3.5 * T}" fill="${CYAN}" fill-opacity="0.35" stroke="${INK}" stroke-width="2"/>`;
  b += `<circle cx="${cx}" cy="${cy}" r="${1 * T}" fill="${AMBER}" fill-opacity="0.6" stroke="${INK}" stroke-width="1.6"/>`;
  b += `<circle cx="${cx}" cy="${cy}" r="14" fill="${PLUM}"/><text class="l" x="${cx}" y="${cy + 38}" text-anchor="middle" style="font-weight:700">you</text>`;
  b += `<text class="l" x="${cx}" y="${cy - T - 8}" text-anchor="middle">1 tile: 100%</text>`;
  b += `<text class="l" x="${cx}" y="${cy - 3.5 * T + 22}" text-anchor="middle" style="font-weight:700">3.5 tiles: call opens</text>`;
  b += `<text class="l" x="${cx}" y="${cy - 4.5 * T + 22}" text-anchor="middle" fill="${GREY}">4.5 tiles: call closes</text>`;
  b += `<circle cx="${cx + 2.4 * T}" cy="${cy + 1.2 * T}" r="11" fill="${ORANGE}"/><text class="l" x="${cx + 2.4 * T + 18}" y="${cy + 1.2 * T + 5}">in the call</text>`;
  b += `<circle cx="${cx - 4 * T}" cy="${cy + 0.6 * T}" r="11" fill="${ORANGE}"/><text class="l" x="${cx - 4 * T}" y="${cy + 0.6 * T + 30}" text-anchor="middle">fading out</text>`;
  b += `<circle cx="${cx + 1.5 * T}" cy="${cy - 5.6 * T + 300}" r="0"/>`;
  b += lines(cx, cy + 4.5 * T + 50, ['Opening and closing at different distances', 'stops a call flickering on the boundary.'], 's', 'middle', 22);

  // Volume curve
  const gx = 760, gy = 600, gw = 300, gh = 200;
  b += `<text class="g" x="${gx + gw / 2}" y="${gy - gh - 30}" text-anchor="middle">Volume by distance</text>`;
  b += `<line x1="${gx}" y1="${gy}" x2="${gx + gw + 20}" y2="${gy}" stroke="${INK}" stroke-width="1.6"/><line x1="${gx}" y1="${gy}" x2="${gx}" y2="${gy - gh - 10}" stroke="${INK}" stroke-width="1.6"/>`;
  const px = (d) => gx + (d / 5) * gw;
  b += `<path d="M${px(0)} ${gy - gh} L${px(1)} ${gy - gh} L${px(4.5)} ${gy} L${px(5)} ${gy}" fill="none" stroke="${ORANGE}" stroke-width="4"/>`;
  for (const d of [0, 1, 3.5, 4.5]) b += `<line x1="${px(d)}" y1="${gy}" x2="${px(d)}" y2="${gy + 6}" stroke="${INK}"/><text class="l" x="${px(d)}" y="${gy + 24}" text-anchor="middle">${d}</text>`;
  b += `<text class="l" x="${gx + gw / 2}" y="${gy + 50}" text-anchor="middle">distance (tiles)</text>`;
  b += `<text class="l" x="${gx - 10}" y="${gy - gh + 5}" text-anchor="end">100%</text><text class="l" x="${gx - 10}" y="${gy + 5}" text-anchor="end">0</text>`;

  // Right: decision flow
  const fx = 1180;
  b += group(fx, 90, 580, 720, 'On the World Server, after every change');
  b += box(fx + 40, 150, 500, 80, 'Everyone\'s authoritative position', 'tile, status, private room', PAPER);
  b += box(fx + 40, 280, 500, 200, '', '', '#fff');
  b += `<text class="t" x="${fx + 290}" y="314" text-anchor="middle">computeSubscriptions (shared/)</text>`;
  b += lines(fx + 70, 352, ['• same private room → connected', '• one inside, one outside → never', '• Do Not Disturb → left out', '• otherwise: open ≤ 3.5, keep < 4.5 tiles'], 'l', 'start', 28);
  b += box(fx + 40, 530, 500, 80, 'Diff against current LiveKit state', 'only the changes are sent');
  b += box(fx + 40, 660, 500, 90, 'LiveKit subscriptions', 'each browser receives just its call', AMBER);
  b += arrow([[fx + 290, 230], [fx + 290, 280]]);
  b += arrow([[fx + 290, 480], [fx + 290, 530]]);
  b += arrow([[fx + 290, 610], [fx + 290, 660]], 'subscribe / unsubscribe', fx + 305, 642, PLUM, 'start');
  b += `<text class="s" x="${W / 2}" y="${H - 40}" text-anchor="middle" style="font-size:16px">The browser never decides who it can hear. Inside a private room everyone plays at full volume, and the office outside goes dark and foggy.</text>`;
  writeFileSync(join(DIR, 'proximity.html'), page(W, H, 'Who hears whom', b));
}

// ---------- 4. Asset pipeline ----------
{
  const W = 1800, H = 760;
  let b = '';
  b += box(50, 160, 300, 110, 'art-direction.md', '64-colour Hollowmere palette', PARCH);
  b += box(50, 330, 300, 110, 'shared/palette.ts', 'same 64 colours, test keeps them equal', PAPER);
  b += arrow([[200, 270], [200, 330]], 'mirrored', 215, 305, INK, 'start');

  b += group(420, 100, 480, 470, 'npm run assets');
  b += box(450, 160, 420, 90, 'Generators in scripts/', 'TypeScript, seeded random numbers', PAPER);
  b += lines(470, 290, ['tiles · walls · furniture · courtyard', 'bodies · outfits · headwear · accessories', 'auras · candle flame · fog · ghost path', 'icons · UI frames · wax seals', 'sounds · office map (Tiled format)'], 'l', 'start', 26);
  b += box(450, 440, 420, 100, 'Palette-checked PNG writer', 'refuses any off-palette pixel', AMBER);
  b += arrow([[660, 250], [660, 275]]);
  b += arrow([[660, 415], [660, 440]]);
  b += arrow([[350, 385], [450, 490]], '', 0, 0, INK);

  b += box(980, 300, 280, 110, 'assets/', 'byte-identical on every run', PAPER);
  b += arrow([[870, 490], [920, 490], [920, 355], [980, 355]]);

  b += box(1340, 160, 400, 100, 'npm run assets:check', 'palette · every file present · 32×32 frames', '#fff');
  b += box(1340, 330, 400, 100, 'Phaser client', 'loads the map, tiles and sprites');
  b += arrow([[1260, 330], [1300, 330], [1300, 210], [1340, 210]]);
  b += arrow([[1260, 380], [1340, 380]]);

  b += group(420, 620, 840, 80, '', true);
  b += `<text class="g" x="445" y="667">Kiro hook</text><text class="l" x="560" y="666">saving a generator script reruns npm run assets and assets:check</text>`;
  b += arrow([[1260, 660], [1780, 660], [1780, 210], [1745, 210]], '', 0, 0, PLUM);
  b += arrow([[660, 620], [660, 570]], '', 0, 0, PLUM);
  b += `<text class="s" x="${W / 2}" y="${H - 15}" text-anchor="middle" style="font-size:16px">No downloaded or hand-drawn art: every tile, sprite, icon, effect and sound in the game comes out of these scripts.</text>`;
  writeFileSync(join(DIR, 'asset-pipeline.html'), page(W, H, 'Every pixel comes from a script', b));
}
console.log('ok');
