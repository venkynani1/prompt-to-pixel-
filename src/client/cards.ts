// Keepsake cards drawn on a canvas so the PNGs look identical on every phone:
// the team event pass, one card per spin (original vs. ours, score + judge's remarks) and the final scorecard.
import { criteriaFor } from '../shared/rubrics';
import { ORGANISER, ordinal, PROGRAMME, teamMembers, type MemoriesResponse, type MemorySpin, type TeamProfile } from '../shared/memories';
import { sceneUrl } from '../shared/bank';

const W = 1080;
const D = '"Bricolage Grotesque", system-ui, sans-serif';
const B = '"Atkinson Hyperlegible", system-ui, sans-serif';
const C = { dusk: '#15112E', panel: '#211B45', panel2: '#2C2559', line: '#3A3270', paper: '#F3F0FF', muted: '#9790C2', r: '#FF5468', g: '#3FE3A6', b: '#5A86FF', warn: '#FFC857' };
type G = CanvasRenderingContext2D;

async function fonts() {
  try { await Promise.all([document.fonts.load(`800 60px ${D}`), document.fonts.load(`700 30px ${B}`), document.fonts.load(`400 30px ${B}`)]); } catch { /* system fonts */ }
}
export function loadImg(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Could not load ${src}`)); i.src = src; });
}
function rr(g: G, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function fit(g: G, text: string, maxW: number, size: number, weight = 800, font = D) {
  let s = size;
  do { g.font = `${weight} ${s}px ${font}`; s -= 2; } while (g.measureText(text).width > maxW && s > 16);
}
function wrap(g: G, text: string, maxW: number): string[] {
  const out: string[] = []; let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
function rgbText(g: G, text: string, x: number, y: number) {
  g.fillStyle = 'rgba(255,84,104,.85)'; g.fillText(text, x - 4, y);
  g.fillStyle = 'rgba(90,134,255,.85)'; g.fillText(text, x + 4, y);
  g.fillStyle = C.paper; g.fillText(text, x, y);
}

function base(h: number) {
  const c = document.createElement('canvas'); c.width = W; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = C.dusk; g.fillRect(0, 0, W, h);
  let gr = g.createRadialGradient(W * 0.15, 0, 0, W * 0.15, 0, 900); gr.addColorStop(0, '#5A86FF40'); gr.addColorStop(1, 'transparent'); g.fillStyle = gr; g.fillRect(0, 0, W, h);
  gr = g.createRadialGradient(W * 0.9, h, 0, W * 0.9, h, 900); gr.addColorStop(0, '#FF546833'); gr.addColorStop(1, 'transparent'); g.fillStyle = gr; g.fillRect(0, 0, W, h);
  // the app's subpixel texture
  g.globalAlpha = 0.05;
  for (let x = 0; x < W; x += 4) { g.fillStyle = C.r; g.fillRect(x, 0, 1, h); g.fillStyle = C.g; g.fillRect(x + 1, 0, 1, h); g.fillStyle = C.b; g.fillRect(x + 2, 0, 1, h); }
  g.globalAlpha = 1;
  g.lineWidth = 8; const edge = g.createLinearGradient(0, 0, W, h); edge.addColorStop(0, C.r); edge.addColorStop(0.5, C.g); edge.addColorStop(1, C.b);
  g.strokeStyle = edge; rr(g, 20, 20, W - 40, h - 40, 44); g.stroke();
  return { c, g };
}

function wordmark(g: G, y: number, size = 76) {
  g.textBaseline = 'alphabetic'; g.font = `800 ${size}px ${D}`;
  const a = 'Prompt', b = 'Pixel', gap = size * 0.18, bar = size * 0.16, bars = bar * 3 + size * 0.12;
  const total = g.measureText(a).width + gap + bars + gap + g.measureText(b).width;
  let x = (W - total) / 2;
  g.textAlign = 'left'; g.fillStyle = C.paper; g.fillText(a, x, y); x += g.measureText(a).width + gap;
  [C.r, C.g, C.b].forEach((col, i) => { g.fillStyle = col; rr(g, x + i * (bar + size * 0.06), y - size * 0.68, bar, size * 0.62, 4); g.fill(); });
  x += bars + gap;
  rgbText(g, b, x, y);
}

async function photo(g: G, src: string | null, x: number, y: number, w: number, h: number, fallback: string, contain = false) {
  g.save(); rr(g, x, y, w, h, 30); g.clip();
  g.fillStyle = C.panel; g.fillRect(x, y, w, h);
  let drawn = false;
  if (src) {
    try {
      const img = await loadImg(src);
      const s = contain ? Math.min(w / img.width, h / img.height) : Math.max(w / img.width, h / img.height);
      g.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
      drawn = true;
    } catch { /* fallback below */ }
  }
  if (!drawn) {
    g.fillStyle = C.panel2; g.fillRect(x, y, w, h);
    g.textAlign = 'center'; fit(g, fallback, w * 0.8, Math.min(140, h * 0.4));
    rgbText(g, fallback, x + w / 2, y + h / 2 + h * 0.08);
  }
  g.restore();
  g.lineWidth = 4; g.strokeStyle = C.line; rr(g, x, y, w, h, 30); g.stroke();
}

function label(g: G, text: string, value: string, x: number, y: number, maxW: number, size = 40) {
  g.textAlign = 'left'; g.fillStyle = C.muted; g.font = `700 22px ${B}`; g.fillText(text.toUpperCase().split('').join(' '), x, y);
  g.fillStyle = C.paper; fit(g, value || '—', maxW, size, 800); g.fillText(value || '—', x, y + size + 8);
}

function pill(g: G, text: string, cx: number, y: number, bg: string, fg = C.dusk, size = 28) {
  g.font = `800 ${size}px ${D}`; const w = g.measureText(text).width + 60;
  g.fillStyle = bg; rr(g, cx - w / 2, y, w, size + 30, (size + 30) / 2); g.fill();
  g.fillStyle = fg; g.textAlign = 'center'; g.fillText(text, cx, y + size + 6);
}

export const passId = (t: TeamProfile) => `P2P-${t.event.code}-T${String(t.teamNo ?? 0).padStart(2, '0')}`;

/** The team's event pass: selfie, team name, members, college, event, date. */
export async function renderPass(t: TeamProfile): Promise<HTMLCanvasElement> {
  await fonts();
  const H = 1720; const { c, g } = base(H);
  wordmark(g, 150);
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 26px ${B}`;
  g.fillText(`${PROGRAMME}  ·  ${ORGANISER}`.toUpperCase(), W / 2, 205);
  pill(g, 'OFFICIAL TEAM EVENT PASS', W / 2, 238, C.warn);
  await photo(g, t.selfieUrl, 100, 330, 880, 620, `#${t.teamNo ?? ''}`);
  g.textAlign = 'center'; fit(g, t.name, 880, 96); rgbText(g, t.name, W / 2, 1060);
  pill(g, `TEAM ${t.teamNo ?? '–'}`, W / 2, 1090, C.g);
  const people = teamMembers(t);
  g.fillStyle = C.paper; g.textAlign = 'center';
  fit(g, people.join('  ·  '), 880, 36, 700, B);
  const lines = wrap(g, people.join('  ·  '), 880).slice(0, 2);
  lines.forEach((l, i) => g.fillText(l, W / 2, 1210 + i * 48));
  label(g, 'Event', t.event.name, 100, 1330, 560, 40);
  label(g, 'Date', t.event.date, 700, 1330, 280, 36);
  label(g, 'College', t.college ?? '—', 100, 1440, 560, 34);
  label(g, 'Pass ID', passId(t), 700, 1440, 280, 30);
  g.textAlign = 'center'; g.fillStyle = C.g; g.font = `800 30px ${D}`;
  g.fillText('●  ACCESS GRANTED  ●', W / 2, 1600);
  g.fillStyle = C.muted; g.font = `400 22px ${B}`; g.fillText('Race the clock. Turn prompts into pixels.', W / 2, 1650);
  return c;
}

/** One card per spin: the original (or the mashup brief) beside the team's image, the score and the judge's remarks. */
export async function renderSpinCard(t: TeamProfile, s: MemorySpin): Promise<HTMLCanvasElement> {
  await fonts();
  const crit = s.criteria ? criteriaFor(s.roundNo) : [];
  const fb = s.feedback ?? (s.hostScored ? 'Scored by the host.' : s.score === null ? 'This image was not scored.' : '');
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = `400 30px ${B}`;
  const fbLines = fb ? wrap(measure, `“${fb}”`, W - 200).slice(0, 5) : [];
  const H = 1010 + crit.length * 58 + (fbLines.length ? 66 + fbLines.length * 40 : 0) + 130;
  const { c, g } = base(H);
  wordmark(g, 120, 56);
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 26px ${B}`;
  g.fillText((s.roundNo === 1 ? `Round 1 · Scene Recall · scene ${s.seq}` : `Round 2 · Movie Mashup · ${s.seq}`).toUpperCase(), W / 2, 175);
  const title = s.roundNo === 1 ? s.title : s.concepts.join(' + ');
  g.fillStyle = C.paper; fit(g, title, 960, 56); g.fillText(title, W / 2, 245);

  const top = 290, side = 460;
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 24px ${B}`;
  if (s.roundNo === 1 && s.sceneId) {
    g.fillText('THE ORIGINAL', 60 + side / 2, top + 30);
    await photo(g, sceneUrl(s.sceneId, 'full'), 60, top + 50, side, side, '?', true);
  } else {
    g.fillText('THE BRIEF', 60 + side / 2, top + 30);
    g.fillStyle = C.panel; rr(g, 60, top + 50, side, side, 30); g.fill();
    const reels = ['Genre', 'Hero', 'Setting'];
    s.concepts.forEach((x, i) => {
      const y = top + 50 + 40 + i * 140;
      g.textAlign = 'left'; g.fillStyle = [C.r, C.g, C.b][i]; g.font = `700 22px ${B}`; g.fillText(reels[i].toUpperCase(), 100, y + 26);
      g.fillStyle = C.paper; g.font = `800 34px ${D}`;
      wrap(g, x, side - 80).slice(0, 2).forEach((l, j) => g.fillText(l, 100, y + 70 + j * 40));
    });
  }
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 24px ${B}`;
  g.fillText(`OUR ${s.roundNo === 1 ? 'IMAGE' : 'POSTER'}`, W - 60 - side / 2, top + 30);
  await photo(g, s.imageUrl, W - 60 - side, top + 50, side, side, '?', true);

  let y = top + 50 + side + 110;
  g.textAlign = 'center'; g.font = `800 120px ${D}`;
  rgbText(g, s.score === null ? '–' : Math.round(s.score).toString(), W / 2, y);
  g.fillStyle = C.muted; g.font = `700 26px ${B}`; g.fillText('POINTS OUT OF 100', W / 2, y + 44);
  y += 100;
  for (const k of crit) {
    const v = s.criteria?.[k.key] ?? 0;
    g.textAlign = 'left'; g.fillStyle = C.muted; g.font = `400 26px ${B}`; g.fillText(k.label, 100, y);
    g.textAlign = 'right'; g.fillStyle = C.paper; g.font = `700 26px ${B}`; g.fillText(`${(v / 10 * k.weight).toFixed(1)} / ${k.weight}`, W - 100, y);
    g.fillStyle = C.panel2; rr(g, 100, y + 12, W - 200, 12, 6); g.fill();
    g.fillStyle = C.g; rr(g, 100, y + 12, Math.max(12, (W - 200) * v / 10), 12, 6); g.fill();
    y += 58;
  }
  if (fb) {
    y += 20;
    g.textAlign = 'left'; g.fillStyle = C.muted; g.font = `700 22px ${B}`; g.fillText("JUDGE'S REMARKS", 100, y);
    g.fillStyle = C.paper; g.font = `400 30px ${B}`;
    fbLines.forEach((l, i) => g.fillText(l, 100, y + 46 + i * 40));
  }
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 24px ${B}`;
  g.fillText(`${t.name}  ·  ${t.event.name}  ·  ${t.event.date}`.toUpperCase(), W / 2, H - 70);
  return c;
}

/** Final scorecard: rank, total, every spin's score. */
export async function renderScorecard(m: MemoriesResponse): Promise<HTMLCanvasElement> {
  await fonts();
  const t = m.team; const rows = m.spins;
  const H = 1140 + rows.length * 64 + (m.bonus ? 64 : 0) + 130;
  const { c, g } = base(H);
  wordmark(g, 140);
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 26px ${B}`; g.fillText(`${PROGRAMME}  ·  ${ORGANISER}`.toUpperCase(), W / 2, 195);
  const podium = m.rank !== null && m.rank <= 3;
  pill(g, m.rank === 1 ? 'CHAMPIONS' : podium ? 'PODIUM FINISH' : 'MISSION COMPLETE', W / 2, 235, podium ? C.warn : C.g);
  await photo(g, t.selfieUrl, 240, 330, 600, 400, `#${t.teamNo ?? ''}`);
  g.textAlign = 'center'; fit(g, t.name, 880, 80); rgbText(g, t.name, W / 2, 830);
  g.fillStyle = C.muted; fit(g, teamMembers(t).join('  ·  '), 900, 30, 400, B); g.fillText(teamMembers(t).join('  ·  '), W / 2, 880);
  const stat = (k: string, v: string, x: number) => {
    g.fillStyle = C.panel; rr(g, x, 920, 420, 150, 26); g.fill();
    g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 22px ${B}`; g.fillText(k, x + 210, 962);
    g.fillStyle = C.paper; fit(g, v, 380, 64); g.fillText(v, x + 210, 1040);
  };
  stat('FINAL POSITION', m.rank ? `${ordinal(m.rank)} of ${m.teamCount}` : '–', 100);
  stat('TOTAL POINTS', Math.round(m.total).toString(), 560);
  let y = 1140;
  for (const s of rows) {
    g.textAlign = 'left'; g.fillStyle = s.roundNo === 1 ? C.r : C.b; rr(g, 100, y - 30, 10, 40, 5); g.fill();
    g.fillStyle = C.paper; fit(g, `${s.roundNo === 1 ? 'Scene' : 'Mashup'} ${s.seq}: ${s.roundNo === 1 ? s.title : s.concepts.join(' + ')}`, 700, 30, 700, B);
    g.fillText(`${s.roundNo === 1 ? 'Scene' : 'Mashup'} ${s.seq}: ${s.roundNo === 1 ? s.title : s.concepts.join(' + ')}`, 130, y);
    g.textAlign = 'right'; g.font = `800 36px ${D}`; g.fillText(s.score === null ? '–' : Math.round(s.score).toString(), W - 100, y);
    y += 64;
  }
  if (m.bonus) {
    g.textAlign = 'left'; g.fillStyle = C.warn; g.font = `700 30px ${B}`; g.fillText('Mystery round points', 130, y);
    g.textAlign = 'right'; g.font = `800 36px ${D}`; g.fillText(`${m.bonus > 0 ? '+' : ''}${m.bonus}`, W - 100, y);
  }
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 24px ${B}`;
  g.fillText(`${t.event.name}  ·  ${t.event.date}`.toUpperCase(), W / 2, H - 70);
  return c;
}

export function canvasBlob(c: HTMLCanvasElement, type = 'image/png', q?: number) {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the card'))), type, q));
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
