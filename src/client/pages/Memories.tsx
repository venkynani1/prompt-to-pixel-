import { useParams } from 'react-router-dom';
import { ordinal, teamMembers } from '../../shared/memories';
import { MemoriesPanel, useMemories } from '../components/memories';
import { Notice, Shell, Wordmark } from '../components/ui';

/** Opened from the share QR: teammates see and download their team's memories without logging in. */
export function Memories() {
  const key = useParams().key ?? '';
  const { m, err } = useMemories(key);
  if (!m) return <Shell><Wordmark size="sm" /><div className="mt-16"><Notice kind={err ? 'error' : 'info'}>{err ?? 'Opening your memories…'}</Notice></div></Shell>;
  const t = m.team;
  return (
    <Shell>
      <Wordmark size="sm" />
      <section className="mt-8 grid gap-6">
        <div>
          <p className="text-muted">{t.event.name} · {t.event.date}</p>
          <h1 className="text-5xl font-extrabold mt-1">{t.name}</h1>
          <p className="text-muted mt-2">Team {t.teamNo} · {teamMembers(t).join(', ')}</p>
        </div>
        {t.selfieUrl && <img src={t.selfieUrl} alt={`Team selfie of ${t.name}`} className="w-full rounded-2xl" />}
        {m.ready ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-panel p-4"><p className="text-sm text-muted">Final position</p><p className="display text-4xl font-extrabold">{m.rank ? ordinal(m.rank) : '–'}<span className="text-lg text-muted font-normal"> of {m.teamCount}</span></p></div>
              <div className="rounded-2xl bg-panel p-4"><p className="text-sm text-muted">Total points</p><p className="display text-4xl font-extrabold">{Math.round(m.total)}</p></div>
            </div>
            <MemoriesPanel m={m} shareable={false} />
            <ul className="grid gap-3">
              {m.spins.map((s, i) => (
                <li key={i} className="grid grid-cols-[5rem_1fr_auto] items-center gap-3 rounded-xl bg-panel p-3">
                  <img src={s.imageUrl} alt={`Our image for ${s.roundNo === 1 ? s.title : s.concepts.join(' + ')}`} className="aspect-square w-20 rounded-lg object-cover" loading="lazy" />
                  <div className="min-w-0"><p className="text-sm text-muted">{s.roundNo === 1 ? `Scene ${s.seq}` : `Mashup ${s.seq}`}</p><p className="font-bold truncate">{s.roundNo === 1 ? s.title : s.concepts.join(' + ')}</p></div>
                  <span className="display text-3xl font-extrabold tabular-nums">{s.score === null ? '–' : Math.round(s.score)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : <Notice>Your memories unlock when the host shows the final standings. Keep this page open — it checks again by itself.</Notice>}
      </section>
    </Shell>
  );
}
