import { useCallback, useEffect, useRef, useState } from 'react';
import { teamMembers, type TeamProfile } from '../../shared/memories';
import { canvasBlob, passId, renderPass, saveBlob } from '../cards';
import { api, prepareSelfie } from '../lib';
import { Notice } from './ui';

export function useTeamProfile(code: string, enabled: boolean) {
  const [profile, setProfile] = useState<TeamProfile | null>(null);
  const load = useCallback(() => api<TeamProfile>(`/api/events/${code}/team`).then(setProfile).catch(() => {}), [code]);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  return { profile, reload: load };
}

/** Step 2 of registration: the team selfie (camera or gallery). */
export function TeamSelfie({ code, teamName, members, canSkip, onDone, onSkip }: {
  code: string; teamName: string; members: string[]; canSkip: boolean; onDone: () => void; onSkip?: () => void;
}) {
  const [prep, setPrep] = useState<{ blob: Blob; previewUrl: string } | null>(null);
  const [busy, setBusy] = useState<'prep' | 'send' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  async function choose(f?: File) {
    if (!f) return;
    setBusy('prep'); setMsg(null);
    try { setPrep(await prepareSelfie(f)); } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  }
  async function send() {
    if (!prep) return;
    setBusy('send'); setMsg(null);
    const fd = new FormData();
    fd.set('photo', prep.blob, prep.blob.type === 'image/webp' ? 'selfie.webp' : 'selfie.jpg');
    try { await api(`/api/events/${code}/selfie`, { method: 'POST', body: fd }); onDone(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <section className="mt-8 grid gap-5">
      <div>
        <p className="text-muted">Step 2 of 2</p>
        <h1 className="text-5xl font-extrabold">Team selfie</h1>
        <p className="text-muted mt-2">Squeeze in, {teamName}! This photo goes on your team event pass and your memories.{members.length ? ` (${members.join(', ')})` : ''}</p>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
      <input ref={gallery} type="file" accept="image/*" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
      {prep
        ? <img src={prep.previewUrl} alt="Your team selfie" className="w-full rounded-2xl" />
        : <div className="aspect-[4/3] rounded-2xl bg-panel grid place-items-center text-center text-muted px-8 border-2 border-dashed border-line">
            {busy === 'prep' ? 'Preparing photo…' : 'Everyone in the frame, then tap "Take team selfie".'}
          </div>}
      {msg && <Notice kind="error">{msg}</Notice>}
      {prep ? (
        <div className="grid grid-cols-[auto_1fr] gap-3">
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => camera.current?.click()}>Retake</button>
          <button className="btn text-lg" disabled={!!busy} onClick={send}>{busy === 'send' ? 'Uploading…' : 'Use this photo'}</button>
        </div>
      ) : (
        <div className="grid gap-3">
          <button className="btn text-lg min-h-14" disabled={!!busy} onClick={() => camera.current?.click()}>Take team selfie</button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => gallery.current?.click()}>Upload a photo instead</button>
        </div>
      )}
      <p className="text-sm text-muted">Everyone in the photo agrees to it appearing on your pass and in your team's memories. It is not shown on the big screen.</p>
      {canSkip && onSkip && <button className="text-sm text-muted underline underline-offset-4 justify-self-start" onClick={onSkip}>The game has started — skip for now</button>}
    </section>
  );
}

/** The team event pass, drawn on a canvas so the download is identical on every phone. */
export function PassView({ profile, onClose, closeLabel = 'Continue' }: { profile: TeamProfile; onClose: () => void; closeLabel?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let live = true;
    renderPass(profile).then((c) => { if (live) { canvas.current = c; setUrl(c.toDataURL('image/jpeg', 0.9)); } }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [profile]);
  return (
    <section className="mt-8 grid gap-5 justify-items-center">
      <p className="text-muted">Your team event pass</p>
      {url
        ? <img src={url} alt={`Event pass for ${profile.name}, team ${profile.teamNo}: ${teamMembers(profile).join(', ')}`} className="w-full max-w-sm rounded-[22px] shadow-[0_0_40px_rgba(90,134,255,.35)]" />
        : <div className="w-full max-w-sm aspect-[1080/1720] rounded-[22px] bg-panel grid place-items-center text-muted">{err ?? 'Printing your pass…'}</div>}
      <div className="grid gap-3 w-full">
        <button className="btn btn-ghost" disabled={!url} onClick={async () => canvas.current && saveBlob(await canvasBlob(canvas.current), `${passId(profile)}-team-pass.png`)}>Download pass</button>
        <button className="btn text-lg" onClick={onClose}>{closeLabel}</button>
      </div>
    </section>
  );
}
