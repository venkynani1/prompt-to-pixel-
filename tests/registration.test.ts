import { describe, expect, it } from 'vitest';
import { addSelfie, makeHarness, submitForm, webp } from './harness';
import { linkedInPost } from '../src/shared/memories';

type H = Awaited<ReturnType<typeof makeHarness>>;
const act = (host: any, code: string, action: string) => host.json(`/api/events/${code}/host/action`, { method: 'POST', json: { action } });
const skipPreview = (h: H) => h.db.query(`UPDATE round_configs SET spin_at=now()-interval '30 seconds', preview_from=now()-interval '20 seconds',
  preview_until=now()-interval '1 second', opens_at=now()-interval '1 second' WHERE spin_at IS NOT NULL AND revealed_at IS NULL`);

async function createEvent(h: H, teams = 2, name = 'Prompt to Pixel') {
  const host = h.client();
  const r = await host.json('/api/host/start', { method: 'POST', json: { name, teams } });
  expect(r.status).toBe(200);
  return { host, code: r.body.code as string };
}

const reg = (over: Record<string, unknown> = {}) => ({
  teamName: 'Pixel Pirates', leadName: 'Asha Kumar', members: ['Ravi S', 'Meena R', ''], college: 'Anna University', ...over,
});

async function register(h: H, code: string, over: Record<string, unknown> = {}) {
  const c = h.client();
  const r = await c.json(`/api/events/${code}/register-team`, { method: 'POST', json: reg(over) });
  return { c, r };
}

describe('host link → create event (fixed host password)', () => {
  it('creates events without typing a password and reopens any running game with 1234567890', async () => {
    const h = await makeHarness();
    const first = await createEvent(h, 2, 'Morning batch');
    // the same host browser can start a fresh game without confirming
    const again = await first.host.json('/api/host/start', { method: 'POST', json: { name: 'Second batch', teams: 3 } });
    expect(again.status).toBe(200);
    // another browser must confirm, then it replaces the running game
    const other = h.client();
    const refused = await other.json('/api/host/start', { method: 'POST', json: { name: 'Third batch' } });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('Second batch');
    const third = await other.json('/api/host/start', { method: 'POST', json: { name: 'Third batch', replace: true } });
    expect(third.status).toBe(200);
    expect((await h.client().json('/api/active')).body.code).toBe(third.body.code);
    const status = await h.client().json('/api/host/status');
    expect(status.body).toMatchObject({ hasEvent: true, name: 'Third batch', phase: 'lobby', loggedIn: false });

    expect((await h.client().json('/api/host/login', { method: 'POST', json: { password: 'wrong-one' } })).status).toBe(401);
    const laptop = h.client();
    expect((await laptop.json('/api/host/login', { method: 'POST', json: { password: '1234567890' } })).status).toBe(200);
    expect((await laptop.json(`/api/events/${third.body.code}/host/overview`)).status).toBe(200);
    // an older event also uses the fixed password
    expect((await h.client().json(`/api/events/${again.body.code}/host/login`, { method: 'POST', json: { password: '1234567890' } })).status).toBe(200);
  });
});

describe('one registration per team', () => {
  it('assigns team numbers automatically, validates details, and adds numbers when the host ran out', async () => {
    const h = await makeHarness();
    const { host, code } = await createEvent(h, 2);
    const a = await register(h, code);
    expect(a.r.status).toBe(200);
    expect(a.r.body).toMatchObject({ teamNo: 1, name: 'Pixel Pirates' });
    const me = (await a.c.json(`/api/events/${code}/state`)).body.me;
    expect(me).toMatchObject({ teamNo: 1, name: 'Pixel Pirates', named: true, hasSelfie: false });
    const profile = (await a.c.json(`/api/events/${code}/team`)).body;
    expect(profile).toMatchObject({ teamNo: 1, leadName: 'Asha Kumar', members: ['Ravi S', 'Meena R'], college: 'Anna University', selfieUrl: null });
    expect(profile.memoryKey).toMatch(/^[0-9a-f]{32}$/);

    expect((await register(h, code, { teamName: 'pixel pirates' })).r.status).toBe(409);
    expect((await register(h, code, { teamName: 'Team 2' })).r.status).toBe(400);
    expect((await register(h, code, { teamName: 'Ok Name', leadName: 'X' })).r.status).toBe(400);
    expect((await register(h, code, { teamName: 'Ok Name', members: ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'] })).r.status).toBe(400);

    // three phones at once: distinct numbers, and the host's 2 prepared numbers are extended to 3 and 4
    const rs = await Promise.all(['Neon Ninjas', 'Byte Bandits', 'Prompt Queens'].map((n) => register(h, code, { teamName: n })));
    expect(rs.map((x) => x.r.status)).toEqual([200, 200, 200]);
    expect(rs.map((x) => x.r.body.teamNo).sort()).toEqual([2, 3, 4]);
    const ov = (await host.json(`/api/events/${code}/host/overview`)).body;
    expect(ov.teams.filter((t: any) => t.joined_at)).toHaveLength(4);
    expect(ov.teams.find((t: any) => t.team_no === 1)).toMatchObject({ lead_name: 'Asha Kumar', college: 'Anna University', selfie_url: null });

    // a teammate (or the same person on a new phone) rejoins with the recovery PIN
    expect(a.r.body.recoveryPin).toMatch(/^\d{6}$/);
    const phone2 = h.client();
    expect((await phone2.json(`/api/events/${code}/rejoin`, { method: 'POST', json: { recoveryPin: a.r.body.recoveryPin } })).status).toBe(200);
    expect((await phone2.json(`/api/events/${code}/state`)).body.me.name).toBe('Pixel Pirates');

    await act(host, code, 'final');
    expect((await register(h, code, { teamName: 'Too Late' })).r.status).toBe(409);
  });
});

describe('team selfie → event pass', () => {
  it('stores the selfie privately: own team and host only', async () => {
    const h = await makeHarness();
    const { host, code } = await createEvent(h, 2);
    const a = await register(h, code);
    const b = await register(h, code, { teamName: 'Neon Ninjas' });
    const fd = new FormData();
    fd.set('photo', new Blob([await webp('#33aa77', 320, 240)], { type: 'image/webp' }), 'selfie.webp');
    const up = await a.c.json(`/api/events/${code}/selfie`, { method: 'POST', body: fd });
    expect(up.status).toBe(200);
    expect((await a.c.json(`/api/events/${code}/state`)).body.me.hasSelfie).toBe(true);
    const url = (await a.c.json(`/api/events/${code}/team`)).body.selfieUrl as string;
    expect(url).toBe(up.body.selfieUrl);
    expect((await a.c.req(url)).status).toBe(200);
    expect((await host.req(url)).status).toBe(200);
    expect((await b.c.req(url)).status).toBe(403);
    expect((await h.client().req(url)).status).toBe(403);
    const pk = (await host.json(`/api/events/${code}/host/overview`)).body.event.projectorKey;
    expect((await h.client().req(`${url}?pk=${pk}`)).status).toBe(403);

    const bad = new FormData();
    bad.set('photo', new Blob([new TextEncoder().encode('not an image')], { type: 'image/png' }), 'x.png');
    expect((await a.c.json(`/api/events/${code}/selfie`, { method: 'POST', body: bad })).status).toBe(415);
    expect((await h.client().json(`/api/events/${code}/selfie`, { method: 'POST', body: fd })).status).toBe(401);
  });
});

describe('recovery PIN: rejoin after falling out of the game', () => {
  it('every team gets its own 6-digit PIN; it rejoins from any phone, mid-game, with everything kept', async () => {
    const h = await makeHarness();
    const { host, code } = await createEvent(h, 3);
    const a = await register(h, code);
    const b = await register(h, code, { teamName: 'Neon Ninjas' });
    const pinA = a.r.body.recoveryPin as string, pinB = b.r.body.recoveryPin as string;
    expect(pinA).toMatch(/^\d{6}$/);
    expect(pinB).not.toBe(pinA);
    await addSelfie(a.c, code);
    // the team sees its own PIN; the host sees every team's PIN; memories never carry it
    const profile = (await a.c.json(`/api/events/${code}/team`)).body;
    expect(profile.recoveryPin).toBe(pinA);
    const ov = (await host.json(`/api/events/${code}/host/overview`)).body;
    expect(ov.teams.filter((t: any) => t.joined_at).map((t: any) => t.recovery_pin).sort()).toEqual([pinA, pinB].sort());
    expect((await h.client().json(`/api/memories/${profile.memoryKey}`)).body.team.recoveryPin).toBeUndefined();
    expect(JSON.stringify((await h.client().json(`/api/events/${code}/state`)).body)).not.toContain(pinA);

    // mid-game: the phone dies, the team rejoins on another phone and keeps its upload
    await act(host, code, 'spin1');
    await skipPreview(h);
    expect((await a.c.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#ff0000')) })).status).toBe(200);
    const newPhone = h.client();
    expect((await newPhone.json(`/api/events/${code}/rejoin`, { method: 'POST', json: { recoveryPin: `${pinA.slice(0, 3)} ${pinA.slice(3)}` } })).body)
      .toMatchObject({ name: 'Pixel Pirates', teamNo: 1 });
    const me = (await newPhone.json(`/api/events/${code}/state`)).body.me;
    expect(me).toMatchObject({ name: 'Pixel Pirates', hasSelfie: true });
    expect(me.current).not.toBeNull();
    // the old phone stays logged in too; team number + recovery PIN also works on the old login
    expect((await a.c.json(`/api/events/${code}/state`)).body.me.name).toBe('Pixel Pirates');
    expect((await h.client().json(`/api/events/${code}/join`, { method: 'POST', json: { teamNo: 1, pin: pinA } })).status).toBe(200);
    // a recovery PIN only works in its own game
    const other = await host.json('/api/host/start', { method: 'POST', json: { name: 'Other game', teams: 1 } });
    expect((await h.client().json(`/api/events/${other.body.code}/rejoin`, { method: 'POST', json: { recoveryPin: pinA } })).status).toBe(401);
  });

  it('wrong PINs are refused, and guessing is blocked after 30 tries from one network', async () => {
    const h = await makeHarness();
    const { code } = await createEvent(h, 2);
    const a = await register(h, code);
    const pin = a.r.body.recoveryPin as string;
    const wrong = pin === '111112' ? '111113' : '111112';
    const guesser = h.client();
    const tryPin = (p: string, ip = '203.0.113.7') => guesser.json(`/api/events/${code}/rejoin`, { method: 'POST', headers: { 'cf-connecting-ip': ip }, json: { recoveryPin: p } });
    expect((await tryPin(wrong)).status).toBe(401);
    expect((await tryPin('12')).status).toBe(401);
    for (let i = 0; i < 28; i++) await tryPin(wrong);
    expect((await tryPin(pin)).status).toBe(429); // even the right PIN waits once the address is blocked
    expect((await tryPin(pin, '198.51.100.9')).status).toBe(200); // other networks are unaffected
  });
});

describe('the team selfie is mandatory', () => {
  it('a team without a selfie cannot upload images; after the selfie it can', async () => {
    const h = await makeHarness();
    const { host, code } = await createEvent(h, 2);
    const a = await register(h, code);
    expect((await a.c.json(`/api/events/${code}/state`)).body.me.hasSelfie).toBe(false);
    await act(host, code, 'spin1');
    await skipPreview(h);
    const refused = await a.c.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#ff0000')) });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/selfie/i);
    await addSelfie(a.c, code);
    expect((await a.c.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#ff0000')) })).status).toBe(200);
  });
});

describe('memories after the final standings', () => {
  it('unlock at the end, open for teammates via the share key, and fill the LinkedIn post', async () => {
    const h = await makeHarness();
    const { host, code } = await createEvent(h, 2, 'Prompt to Pixel');
    const a = await register(h, code);
    const b = await register(h, code, { teamName: 'Neon Ninjas' });
    const fd = new FormData();
    fd.set('photo', new Blob([await webp('#33aa77', 320, 240)], { type: 'image/webp' }), 'selfie.webp');
    await a.c.json(`/api/events/${code}/selfie`, { method: 'POST', body: fd });
    await addSelfie(b.c, code);
    const key = (await a.c.json(`/api/events/${code}/team`)).body.memoryKey as string;
    const keyB = (await b.c.json(`/api/events/${code}/team`)).body.memoryKey as string;

    const teammate = h.client(); // scanned the share QR: no login at all
    let m = await teammate.json(`/api/memories/${key}`);
    expect(m.status).toBe(200);
    expect(m.body).toMatchObject({ ready: false, spins: [] });
    expect(m.body.team.name).toBe('Pixel Pirates');

    await act(host, code, 'spin1');
    await skipPreview(h);
    expect((await a.c.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#ff0000'), { prompt: 'red skyline' }) })).status).toBe(200);
    const subB = await b.c.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#0000ff')) });
    expect(subB.status).toBe(200);
    await h.drain();
    expect((await host.json(`/api/events/${code}/host/submissions/${subB.body.submissionId}/score`, { method: 'POST', json: { score: 40 } })).status).toBe(200);
    await act(host, code, 'reveal');
    await act(host, code, 'final');

    m = await teammate.json(`/api/memories/${key}`);
    expect(m.body.ready).toBe(true);
    expect(m.body.teamCount).toBe(2);
    expect(m.body.rank).toBe(1);
    expect(m.body.total).toBeCloseTo(70);
    expect(m.body.spins).toHaveLength(1);
    const s = m.body.spins[0];
    expect(s).toMatchObject({ roundNo: 1, seq: 1, score: 70, feedback: 'Close match.', prompt: 'red skyline', hostScored: false });
    expect(s.sceneId).toBeTruthy();
    expect(Object.keys(s.criteria)).toEqual(expect.arrayContaining(['composition', 'subject', 'colour', 'style', 'detail']));
    // the key opens this team's images (and selfie) without a login, but never another team's
    expect((await teammate.req(s.imageUrl)).status).toBe(200);
    expect((await teammate.req(m.body.team.selfieUrl)).status).toBe(200);
    const bImage = (await teammate.json(`/api/memories/${keyB}`)).body.spins[0].imageUrl as string;
    expect((await teammate.req(bImage.replace(keyB, key))).status).toBe(403);
    expect((await teammate.json(`/api/memories/${'0'.repeat(32)}`)).status).toBe(404);
    expect((await teammate.json('/api/memories/not-a-key')).status).toBe(404);

    const post = linkedInPost(m.body);
    expect(post.startsWith('✨ Not onboarded yet, but already experiencing the journey!')).toBe(true);
    expect(post).toContain('Participating in Prompt to Pixel as part of NEXUS 2026 by Hexaware Technologies');
    expect(post).toContain('our team "Pixel Pirates" (Team 1)');
    expect(post).toContain('finished 1st out of 2 teams');
    expect(post).toContain('@Kirit Balasubramaniam');
    expect(post.trim().endsWith('#NewBeginnings')).toBe(true);
    const mB = (await teammate.json(`/api/memories/${keyB}`)).body;
    expect(mB.spins[0]).toMatchObject({ score: 40, hostScored: true, feedback: null });
    expect(linkedInPost(mB)).toContain('finished 2nd out of 2 teams');
  });

  it('teams that joined the old way still get a memories key', async () => {
    const h = await makeHarness();
    const { code } = await createEvent(h, 1);
    const c = h.client();
    expect((await c.json(`/api/events/${code}/claim`, { method: 'POST', json: { teamNo: 1, pin: '4826', name: 'Old Style' } })).status).toBe(200);
    const p = (await c.json(`/api/events/${code}/team`)).body;
    expect(p.memoryKey).toMatch(/^[0-9a-f]{32}$/);
    expect((await h.client().json(`/api/memories/${p.memoryKey}`)).body.team.name).toBe('Old Style');
  });
});
