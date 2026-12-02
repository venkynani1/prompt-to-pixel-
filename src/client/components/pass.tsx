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
export function TeamSelfie({ code, teamName, members, onDone }: {
  code: string; teamName: string; members: string[]; onDone: () => void;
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
        <p className="text-muted mt-2">Squeeze in, {teamName}! A team selfie is required to play. It goes on your team event pass and your memories.{members.length ? ` (${members.join(', ')})` : ''}</p>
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
      {profile.recoveryPin && <RecoveryPinCard pin={profile.recoveryPin} />}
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

const spaced = (pin: string) => `${pin.slice(0, 3)} ${pin.slice(3)}`;

/** Shown right after the selfie: the code that gets the team back in from any phone. Not printed on the pass (passes get shared). */
export function RecoveryPinCard({ pin }: { pin: string }) {
  return (
    <div className="w-full rounded-2xl bg-panel p-5 ring-2 ring-warn grid gap-2 text-center">
      <p className="font-bold">Your team's recovery PIN</p>
      <p className="display text-6xl font-extrabold tabular-nums tracking-[0.12em] rgb-split" aria-label={`Recovery PIN ${pin.split('').join(' ')}`}>{spaced(pin)}</p>
      <p className="text-sm text-muted">Take a screenshot or write it down, and tell your teammates. If you are ever out of the game: scan the QR code again → <b className="text-paper">Rejoin</b> → type this PIN. Your team, images and scores are kept.</p>
    </div>
  );
}

/** Always at the bottom of the game screen, so the PIN can be read off the phone at any time. */
export function RecoveryPinFooter({ pin }: { pin: string }) {
  return (
    <p className="mt-12 border-t border-panel-2 pt-4 text-sm text-muted">
      Out of the game? Scan the QR → <b className="text-paper">Rejoin</b> → recovery PIN <b className="display text-paper tabular-nums tracking-wider">{spaced(pin)}</b>
    </p>
  );
}
