import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MAX_MEMBERS, PROGRAMME } from '../../shared/memories';
import { Notice, Shell, Wordmark } from '../components/ui';
import { api, useEventState } from '../lib';

/**
 * Scan → ONE person registers the whole team (team name, names, college, a PIN) → team selfie → event pass.
 * The team number is assigned automatically. Teammates don't need to log in; the PIN is only for
 * reopening the team on another phone.
 */
export function Join() {
  const code = (useParams().code ?? '').toUpperCase();
  const nav = useNavigate();
  const { state, error } = useEventState(code);
  const [mode, setMode] = useState<'register' | 'login'>('register');

  useEffect(() => { if (state?.me) nav(`/e/${code}/play`, { replace: true }); }, [state?.me, code, nav]);

  if (error && !state) return <Shell><Wordmark size="sm" /><div className="mt-16"><Notice kind="error">{error === 'Event not found' ? 'This game has ended. Scan the QR code on the big screen again.' : error}</Notice></div></Shell>;
  const over = state && (state.event.phase === 'final' || state.event.phase === 'closed');

  return (
    <Shell>
      <Wordmark size="sm" />
      <div className="mt-8">
        <p className="text-muted">{state ? `${state.event.name} · ${PROGRAMME}` : 'Loading…'}</p>
        <h1 className="text-5xl font-extrabold mt-1">{mode === 'register' ? 'Register your team' : 'Log back in'}</h1>
        <p className="text-muted mt-2">{mode === 'register'
          ? 'Only one person per team registers. Keep this phone for uploads during the game.'
          : 'Use your team number and the PIN you chose when you registered.'}</p>
      </div>
      {over && mode === 'register'
        ? <div className="mt-8"><Notice kind="error">This game has finished, so registration is closed.</Notice></div>
        : mode === 'register' ? <RegisterForm code={code} onDone={() => nav(`/e/${code}/play`)} /> : <LoginForm code={code} onDone={() => nav(`/e/${code}/play`)} />}
      <button className="mt-8 text-muted underline underline-offset-4" onClick={() => setMode(mode === 'register' ? 'login' : 'register')}>
        {mode === 'register' ? 'Already registered? Log in with your team number and PIN' : 'New team? Register instead'}
      </button>
    </Shell>
  );
}

function RegisterForm({ code, onDone }: { code: string; onDone: () => void }) {
  const [f, setF] = useState({ teamName: '', leadName: '', college: '', pin: '', pin2: '' });
  const [members, setMembers] = useState<string[]>(['', '', '']);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: k.startsWith('pin') ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value });
  const pinsMatch = f.pin.length === 4 && f.pin === f.pin2;
  const ok = f.teamName.trim().length >= 2 && f.leadName.trim().length >= 2 && pinsMatch;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      await api(`/api/events/${code}/register-team`, { method: 'POST', json: {
        teamName: f.teamName, leadName: f.leadName, members: members.filter((m) => m.trim()), college: f.college || undefined, pin: f.pin,
      } });
      onDone();
    } catch (err) { setMsg((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="mt-8 grid gap-5">
      <label className="grid gap-2"><span className="font-bold">Team name</span>
        <input className="field text-xl" maxLength={32} value={f.teamName} onChange={set('teamName')} placeholder="e.g. The Pixel Pirates" autoFocus required /></label>
      <label className="grid gap-2"><span className="font-bold">Your name</span>
        <input className="field" maxLength={60} value={f.leadName} onChange={set('leadName')} autoComplete="name" required /></label>
      <fieldset className="grid gap-2">
        <legend className="font-bold mb-2">Your teammates' names</legend>
        {members.map((m, i) => (
          <input key={i} className="field" maxLength={60} value={m} aria-label={`Teammate ${i + 1}`} placeholder={`Teammate ${i + 1}`}
            onChange={(e) => setMembers(members.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
        {members.length < MAX_MEMBERS - 1 && (
          <button type="button" className="justify-self-start text-sm underline underline-offset-4" onClick={() => setMembers([...members, ''])}>Add another teammate</button>
        )}
        <span className="text-sm text-muted">These names go on your team pass and your memories.</span>
      </fieldset>
      <label className="grid gap-2"><span className="font-bold">College <span className="font-normal text-muted">(optional)</span></span>
        <input className="field" maxLength={100} value={f.college} onChange={set('college')} /></label>
      <label className="grid gap-2"><span className="font-bold">Make up a 4-digit team PIN</span>
        <input className="field display text-3xl tracking-[0.4em]" inputMode="numeric" maxLength={4} autoComplete="off" required value={f.pin} onChange={set('pin')} placeholder="••••" />
        <span className="text-sm text-muted">You only need it if you have to log back in on another phone.</span></label>
      <label className="grid gap-2"><span className="font-bold">Type the PIN again</span>
        <input className="field display text-3xl tracking-[0.4em]" inputMode="numeric" maxLength={4} autoComplete="off" required value={f.pin2} onChange={set('pin2')} placeholder="••••" /></label>
      {f.pin2.length === 4 && !pinsMatch && <Notice kind="error">The two PINs don't match.</Notice>}
      {msg && <Notice kind="error">{msg}</Notice>}
      <button className="btn text-lg" disabled={busy || !ok}>{busy ? 'Registering…' : 'Register team'}</button>
    </form>
  );
}

function LoginForm({ code, onDone }: { code: string; onDone: () => void }) {
  const [teamNo, setTeamNo] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form className="mt-8 grid gap-5" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      try { await api(`/api/events/${code}/join`, { method: 'POST', json: { teamNo: Number(teamNo), pin } }); onDone(); }
      catch (err) { setMsg((err as Error).message); } finally { setBusy(false); }
    }}>
      <label className="grid gap-2"><span className="font-bold">Team number</span>
        <input className="field display text-3xl" inputMode="numeric" maxLength={3} value={teamNo} onChange={(e) => setTeamNo(e.target.value.replace(/\D/g, ''))} autoFocus required /></label>
      <label className="grid gap-2"><span className="font-bold">Team PIN</span>
        <input className="field display text-3xl tracking-[0.4em]" inputMode="numeric" maxLength={4} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" required /></label>
      {msg && <Notice kind="error">{msg}</Notice>}
      <button className="btn text-lg" disabled={busy || !teamNo || pin.length !== 4}>{busy ? 'Logging in…' : 'Log in'}</button>
      <p className="text-sm text-muted">Forgot the PIN? Ask the host — they can give your team a new one.</p>
    </form>
  );
}
