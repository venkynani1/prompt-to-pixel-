import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { zipSync } from 'fflate';
import { linkedInPost, ordinal, teamMembers, type MemoriesResponse } from '../../shared/memories';
import { sceneUrl } from '../../shared/bank';
import { canvasBlob, renderPass, renderScorecard, renderSpinCard, saveBlob } from '../cards';
import { api } from '../lib';
import { Notice } from './ui';

const slug = (s: string) => s.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'team';
const ext = (type: string) => (type.includes('png') ? 'png' : type.includes('jpeg') ? 'jpg' : 'webp');
export const memoriesLink = (key: string) => `${location.origin}/m/${key}`;

async function fetchBytes(url: string) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not download ${url} (${res.status})`);
  const b = await res.blob();
  return { bytes: new Uint8Array(await b.arrayBuffer()), type: b.type };
}

/** Builds the memories ZIP entirely in the browser: pass, scorecard, a card per spin, our images, the originals, the post. */
export async function buildMemoriesZip(m: MemoriesResponse, onStep: (s: string) => void) {
  const t = m.team;
  const files: Record<string, Uint8Array> = {};
  const png = async (c: HTMLCanvasElement) => new Uint8Array(await (await canvasBlob(c)).arrayBuffer());
  onStep('Printing your team pass…');
  files['01-team-event-pass.png'] = await png(await renderPass(t));
  onStep('Drawing your scorecard…');
  files['02-final-scorecard.png'] = await png(await renderScorecard(m));
  for (const [i, s] of m.spins.entries()) {
    const n = String(i + 1).padStart(2, '0');
    const dir = `${n}-${s.roundNo === 1 ? `scene-${slug(s.title)}` : `mashup-${s.seq}`}`;
    onStep(`Packing ${s.roundNo === 1 ? `scene ${s.seq}` : `mashup ${s.seq}`} (${i + 1} of ${m.spins.length})…`);
    files[`spins/${dir}/score-card.png`] = await png(await renderSpinCard(t, s));
    const mine = await fetchBytes(s.imageUrl);
    files[`spins/${dir}/our-${s.roundNo === 1 ? 'image' : 'poster'}.${ext(mine.type)}`] = mine.bytes;
    if (s.roundNo === 1 && s.sceneId) {
      const orig = await fetchBytes(sceneUrl(s.sceneId, 'full')).catch(() => null);
      if (orig) files[`spins/${dir}/original-scene.${ext(orig.type)}`] = orig.bytes;
    }
    const lines = [
      s.roundNo === 1 ? `Round 1 · Scene Recall · scene ${s.seq}: ${s.title}` : `Round 2 · Movie Mashup ${s.seq}: ${s.concepts.join(' + ')}`,
      `Score: ${s.score === null ? 'not scored' : `${Math.round(s.score)} / 100`}`,
      s.feedback ? `Judge's remarks: ${s.feedback}` : s.hostScored ? 'Scored by the host.' : '',
      s.prompt ? `Our prompt: ${s.prompt}` : '',
    ].filter(Boolean);
    files[`spins/${dir}/details.txt`] = new TextEncoder().encode(lines.join('\n\n') + '\n');
  }
  if (t.selfieUrl) {
    const selfie = await fetchBytes(t.selfieUrl).catch(() => null);
    if (selfie) files[`team-selfie.${ext(selfie.type)}`] = selfie.bytes;
  }
  files['linkedin-post.txt'] = new TextEncoder().encode(linkedInPost(m) + '\n');
  files['README.txt'] = new TextEncoder().encode([
    `${t.event.name} · ${t.event.date}`,
    `Team ${t.teamNo ?? ''}: ${t.name}`,
    `People: ${teamMembers(t).join(', ')}`,
    t.college ? `College: ${t.college}` : '',
    `Final position: ${m.rank ? `${ordinal(m.rank)} of ${m.teamCount}` : '–'} · ${Math.round(m.total)} points`,
    '',
    'Inside: your team event pass, the final scorecard, and a folder per spin with the original,',
    "your image, a score card with the judge's remarks, and the details. linkedin-post.txt is ready to paste.",
  ].filter((x) => x !== null).join('\n') + '\n');
  onStep('Zipping…');
  // images are already compressed: store them, only deflate text
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: k.endsWith('.txt') ? 6 : 0 }]])) as any);
  return new Blob([zipped as BlobPart], { type: 'application/zip' });
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  return ok;
}

export function useMemories(key: string | null | undefined) {
  const [m, setM] = useState<MemoriesResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const load = () => api<MemoriesResponse>(`/api/memories/${key}`).then((r) => { if (live) { setM(r); setErr(null); } }).catch((e) => live && setErr(e.message));
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    return () => { live = false; clearInterval(t); };
  }, [key]);
  return { m, err };
}

/** Download memories · Share memories (QR) · Copy LinkedIn post. */
export function MemoriesPanel({ m, shareable = true }: { m: MemoriesResponse; shareable?: boolean }) {
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [showPost, setShowPost] = useState(false);
  const link = m.team.memoryKey ? memoriesLink(m.team.memoryKey) : null;
  const post = linkedInPost(m);

  async function download() {
    setMsg(null);
    try {
      const zip = await buildMemoriesZip(m, setStep);
      saveBlob(zip, `PromptToPixel-Memories-${slug(m.team.name)}.zip`);
      setMsg({ kind: 'ok', text: 'Memories downloaded. Open the ZIP to see your pass, scores and images.' });
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); } finally { setStep(null); }
  }
  async function share() {
    if (!link) return;
    if (qr) { setQr(null); return; }
    setQr(await QRCode.toDataURL(link, { margin: 1, width: 640, color: { dark: '#15112E', light: '#F3F0FF' } }));
  }

  return (
    <section className="grid gap-4 rounded-3xl bg-panel p-5">
      <div>
        <h2 className="text-3xl font-extrabold">Your memories</h2>
        <p className="text-muted mt-1">Your team pass, every image you made with the original beside it, your scores and the judge's remarks.</p>
      </div>
      <button className="btn text-lg min-h-14" onClick={download} disabled={!!step}>{step ?? 'Download memories'}</button>
      {shareable && link && (
        <button className="btn btn-ghost min-h-14" onClick={share}>{qr ? 'Hide the QR code' : 'Share memories with teammates'}</button>
      )}
      {qr && link && (
        <figure className="grid justify-items-center gap-3 rounded-2xl bg-panel-2 p-4">
          <img src={qr} alt={`QR code that opens your team's memories: ${link}`} className="w-full max-w-72 rounded-2xl" />
          <figcaption className="text-center text-sm text-muted">Teammates scan this to open and download the same memories. Anyone with this code can see your team's memories.</figcaption>
          <button className="underline text-sm" onClick={async () => setMsg((await copyText(link)) ? { kind: 'ok', text: 'Link copied.' } : { kind: 'error', text: 'Could not copy — long-press the QR instead.' })}>Copy the link instead</button>
        </figure>
      )}
      <button className="btn btn-ghost min-h-14" onClick={async () => {
        const ok = await copyText(post);
        setShowPost(true);
        setMsg(ok ? { kind: 'ok', text: 'LinkedIn post copied. Paste it into a new LinkedIn post, then tag the people named in it.' } : { kind: 'error', text: 'Could not copy automatically — select the text below and copy it.' });
      }}>Copy LinkedIn post</button>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {showPost && <textarea className="field min-h-72 text-sm" readOnly value={post} aria-label="Your LinkedIn post" onFocus={(e) => e.currentTarget.select()} />}
    </section>
  );
}
