import type { AppContext } from './context';
import { randomToken } from './crypto';
import { audit, fastHash, HttpError } from './game';
import { LEADERBOARD_SQL, rankRows } from './state';
import { sceneOf } from './scenes';
import { QuotaError, type ContentType } from './storage';
import { MAX_MEMBERS, type MemoriesResponse, type MemorySpin, type TeamProfile } from '../shared/memories';

function cleanPerson(raw: string, label: string) {
  const v = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (v.length < 2 || v.length > 60) throw new HttpError(400, `${label} must be 2–60 characters`);
  if (!/^[\p{L}\p{M} .'\-]+$/u.test(v)) throw new HttpError(400, `${label} can only have letters, spaces, dots, hyphens and apostrophes`);
  return v;
}

export interface Registration { teamName: string; leadName: string; members: string[]; college?: string; pin: string }

/**
 * One person registers the whole team: team name, their own name, teammates' names, college and a 4-digit PIN
 * (only needed to log back in on another phone). The lowest free team number is assigned automatically; if every
 * number the host prepared is taken, the next number is added so no team is turned away.
 */
export async function registerTeamProfile(ctx: AppContext, event: { id: string }, r: Registration) {
  if (!/^\d{4}$/.test(r.pin) || /^(\d)\1{3}$/.test(r.pin)) throw new HttpError(400, 'Choose a 4-digit PIN that is not all the same digit');
  const name = r.teamName.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 32) throw new HttpError(400, 'Team name must be 2–32 characters');
  if (!/^[\p{L}\p{N} _\-'.&!]+$/u.test(name)) throw new HttpError(400, 'Team name has unsupported characters');
  if (/^team \d+$/i.test(name)) throw new HttpError(400, 'Give your team a real name, not just a number');
  const leadName = cleanPerson(r.leadName, 'Your name');
  const members = r.members.map((m) => m.trim()).filter(Boolean).map((m, i) => cleanPerson(m, `Member ${i + 2}`));
  if (members.length + 1 > MAX_MEMBERS) throw new HttpError(400, `A team can have at most ${MAX_MEMBERS} people`);
  const college = r.college?.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 100) || null;

  const clash = await ctx.db.query(`SELECT 1 FROM teams WHERE event_id=$1 AND name_key=$2`, [event.id, name.toLowerCase()]);
  if (clash.length) throw new HttpError(409, 'Another team already has that name');

  const memoryKey = randomToken(16);
  const details = [name, name.toLowerCase(), leadName, JSON.stringify(members), college, memoryKey];
  let row: { id: string; team_no: number } | undefined;
  try {
    // claim the lowest free number atomically (two phones can never get the same one)
    [row] = await ctx.db.query<any>(
      `UPDATE teams SET joined_at=now(), named=true, name=$2, name_key=$3, lead_name=$4, members=$5::jsonb, college=$6, memory_key=$7
       WHERE id = (SELECT id FROM teams WHERE event_id=$1 AND team_no IS NOT NULL AND joined_at IS NULL AND NOT disabled
                   ORDER BY team_no LIMIT 1 FOR UPDATE SKIP LOCKED)
         AND joined_at IS NULL
       RETURNING id, team_no`, [event.id, ...details]);
    for (let attempt = 0; !row && attempt < 4; attempt++) {
      const [{ n }] = await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM teams WHERE event_id=$1`, [event.id]);
      if (n >= 150) throw new HttpError(403, 'Team limit reached — ask the host');
      try {
        [row] = await ctx.db.query<any>(
          `INSERT INTO teams(id,event_id,name,name_key,anon_label,team_no,named,joined_at,lead_name,members,college,memory_key)
           SELECT $8, $1, $2, $3, 'Entry ' || (coalesce(max(team_no),0)+1), coalesce(max(team_no),0)+1, true, now(), $4, $5::jsonb, $6, $7
           FROM teams WHERE event_id=$1
           RETURNING id, team_no`, [event.id, ...details, crypto.randomUUID()]);
      } catch (e) {
        if (!/teams_no_uidx/.test(String(e))) throw e; // someone else took that number this instant → try the next one
      }
    }
  } catch (e) {
    if (/unique|duplicate/i.test(String(e))) throw new HttpError(409, 'Another team already has that name');
    throw e;
  }
  if (!row) throw new HttpError(503, 'Busy — please try again');
  await ctx.db.batch([
    { text: `INSERT INTO team_credentials(team_id,pin_hash) VALUES($1,$2)
             ON CONFLICT (team_id) DO UPDATE SET pin_hash=EXCLUDED.pin_hash, pin_plain=NULL, failed_attempts=0, locked_until=NULL`,
      params: [row.id, await fastHash(r.pin)] },
    { text: `UPDATE events SET state_version=state_version+1 WHERE id=$1`, params: [event.id] },
  ]);
  await audit(ctx, event.id, `team:${row.id}`, 'team_registered', { teamNo: row.team_no, name, people: members.length + 1 });
  return { teamId: row.id, teamNo: row.team_no, name };
}

/** The team selfie for the event pass. Compressed in the browser; replacing it keeps the old image row (it is small). */
export async function setSelfie(ctx: AppContext, eventId: string, teamId: string, img: { bytes: Uint8Array; type: ContentType }) {
  if (img.bytes.length > 700_000) throw new HttpError(413, 'Photo too large (max 700 KB after compression)');
  const [hs] = await ctx.db.query<any>(`SELECT storage_byte_cap, bytea_byte_cap FROM host_settings WHERE event_id=$1`, [eventId]);
  let stored;
  try {
    stored = await ctx.images.put({ eventId, kind: 'selfie', bytes: img.bytes, contentType: img.type },
      { storageByteCap: Number(hs.storage_byte_cap), byteaByteCap: Number(hs.bytea_byte_cap) });
  } catch (e) {
    if (e instanceof QuotaError) throw new HttpError(507, 'Storage budget reached — tell the host');
    throw e;
  }
  await ctx.db.batch([
    { text: `UPDATE teams SET selfie_image_id=$3 WHERE id=$1 AND event_id=$2`, params: [teamId, eventId, stored.id] },
    { text: `UPDATE events SET state_version=state_version+1 WHERE id=$1`, params: [eventId] },
  ]);
  await audit(ctx, eventId, `team:${teamId}`, 'team_selfie', { imageId: stored.id });
  return { selfieUrl: `/api/img/${stored.id}` };
}

const eventDate = (d: any) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

function profileFrom(t: any, imgQuery = ''): TeamProfile {
  return {
    teamId: t.id, teamNo: t.team_no, name: t.name, leadName: t.lead_name ?? null,
    members: Array.isArray(t.members) ? t.members : JSON.parse(t.members ?? '[]'),
    college: t.college ?? null,
    selfieUrl: t.selfie_image_id ? `/api/img/${t.selfie_image_id}${imgQuery}` : null,
    memoryKey: t.memory_key ?? null,
    event: { code: t.code, name: t.event_name, date: eventDate(t.event_created_at), phase: t.phase },
  };
}

const TEAM_SQL = `SELECT t.*, e.code, e.name AS event_name, e.created_at AS event_created_at, e.phase
                  FROM teams t JOIN events e ON e.id=t.event_id`;

/** The logged-in team's own profile. Teams that joined before registration existed get a memories key on first use. */
export async function teamProfile(ctx: AppContext, teamId: string): Promise<TeamProfile> {
  let [t] = await ctx.db.query<any>(`${TEAM_SQL} WHERE t.id=$1`, [teamId]);
  if (!t) throw new HttpError(404, 'Team not found');
  if (!t.memory_key) {
    await ctx.db.query(`UPDATE teams SET memory_key=$2 WHERE id=$1 AND memory_key IS NULL`, [teamId, randomToken(16)]);
    [t] = await ctx.db.query<any>(`${TEAM_SQL} WHERE t.id=$1`, [teamId]);
  }
  return profileFrom(t);
}

/** Memories for whoever holds the team's key (the logged-in team, or teammates who scanned the share QR). */
export async function loadMemories(ctx: AppContext, key: string): Promise<MemoriesResponse> {
  if (!/^[0-9a-f]{32}$/.test(key)) throw new HttpError(404, 'Memories not found');
  const [t] = await ctx.db.query<any>(`${TEAM_SQL} WHERE t.memory_key=$1 AND NOT t.disabled`, [key]);
  if (!t) throw new HttpError(404, 'Memories not found');
  const q = `?mk=${key}`;
  const team = profileFrom(t, q);
  const ready = t.phase === 'final' || t.phase === 'closed';
  if (!ready) return { ready, team, rank: null, teamCount: 0, total: 0, bonus: 0, spins: [] };

  const [board, subs] = await Promise.all([
    ctx.db.query<any>(LEADERBOARD_SQL, [t.event_id]),
    ctx.db.query<any>(
      `SELECT s.image_id, s.prompt_text, s.status, s.score_total, s.flags, r.round_no, r.seq, r.title, r.bank_item, r.concepts, r.scene,
              (r.revealed_at IS NOT NULL) AS revealed, er.criteria, er.feedback
       FROM submissions s JOIN round_configs r ON r.id=s.round_id
       LEFT JOIN evaluation_results er ON er.submission_id=s.id AND er.is_published
       WHERE s.team_id=$1 AND s.status<>'superseded'
       ORDER BY r.spin_at`, [t.id]),
  ]);
  const ranked = rankRows(board);
  const mine = ranked.find((r) => r.teamId === t.id);
  const spins: MemorySpin[] = subs.map((s) => {
    const scored = s.revealed && s.status === 'scored';
    return {
      roundNo: s.round_no, seq: s.seq, title: s.title, sceneId: s.round_no === 1 ? s.bank_item : null, sceneUrl: sceneOf(s)?.full ?? null,
      concepts: Array.isArray(s.concepts) ? s.concepts : JSON.parse(s.concepts ?? '[]'),
      imageUrl: `/api/img/${s.image_id}${q}`, prompt: s.prompt_text,
      score: scored ? Number(s.score_total) : null,
      criteria: scored ? s.criteria ?? null : null,
      feedback: scored ? s.feedback ?? null : null,
      hostScored: (s.flags ?? []).includes('host_scored'),
      status: s.status === 'needs_review' || s.status === 'host_judging' ? 'queued' : s.status,
    };
  });
  return { ready, team, rank: mine?.rank ?? null, teamCount: ranked.length, total: mine?.total ?? 0, bonus: mine?.bonus ?? 0, spins };
}

