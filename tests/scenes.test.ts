import { describe, expect, it } from 'vitest';
import { addSelfie, makeHarness, submitForm, webp } from './harness';
import { ROUND1_SCENES } from '../src/shared/bank';

type H = Awaited<ReturnType<typeof makeHarness>>;
const act = (host: any, code: string, action: string) => host.json(`/api/events/${code}/host/action`, { method: 'POST', json: { action } });
const skipPreview = (h: H) => h.db.query(`UPDATE round_configs SET spin_at=now()-interval '30 seconds', preview_from=now()-interval '20 seconds',
  preview_until=now()-interval '1 second', opens_at=now()-interval '1 second' WHERE spin_at IS NOT NULL AND revealed_at IS NULL`);

async function photoForm(title: string | null, color: string) {
  const full = await webp(color, 400, 300), judge = await webp(color, 128, 96), thumb = await webp(color, 64, 48);
  const fd = new FormData();
  fd.set('full', new Blob([full], { type: 'image/webp' }), 'full.webp');
  fd.set('judge', new Blob([judge], { type: 'image/webp' }), 'judge.webp');
  fd.set('thumb', new Blob([thumb], { type: 'image/webp' }), 'thumb.webp');
  if (title !== null) fd.set('title', title);
  return { fd, judge };
}

async function setup(h: H) {
  const host = h.client();
  const code = (await host.json('/api/host/start', { method: 'POST', json: { name: 'Prompt to Pixel', teams: 2 } })).body.code as string;
  return { host, code };
}

describe("the host's Round 1 photos", () => {
  it('upload, rename, remove; spins use only the photos; the library carries over to the next event', async () => {
    const h = await makeHarness();
    const { host, code } = await setup(h);
    const a = await photoForm('Marina sunrise', '#ff9900');
    const b = await photoForm('Office_party.jpg', '#0099ff');
    const ra = await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: a.fd });
    expect(ra.status).toBe(200);
    expect((await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: b.fd })).body.title).toBe('Office party');
    // only the host can manage them
    const team = h.client();
    await team.json(`/api/events/${code}/register-team`, { method: 'POST', json: { teamName: 'Pixel Pirates', leadName: 'Asha K', members: [], pin: '4826' } });
    await addSelfie(team, code);
    expect((await team.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: (await photoForm('x', '#000')).fd })).status).toBe(401);
    expect((await h.client().json(`/api/events/${code}/host/scenes`)).status).toBe(401);

    let lib = (await host.json(`/api/events/${code}/host/scenes`)).body;
    expect(lib.photos.map((p: any) => p.title)).toEqual(['Marina sunrise', 'Office party']);
    expect((await host.json(`/api/events/${code}/host/scenes/${ra.body.id}`, { method: 'PATCH', json: { title: 'Marina at sunrise' } })).status).toBe(200);

    // spin 1 and 2: both photos, no repeats, wheel holds only the photos
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      expect((await act(host, code, 'spin1')).status).toBe(200);
      const st = (await team.json(`/api/events/${code}/state`)).body;
      expect(st.round.sceneId).toMatch(/^lib:/);
      expect(st.round.wheel.map((w: any) => w.id).sort()).toEqual(lib.photos.map((p: any) => `lib:${p.id}`).sort());
      expect(st.round.scene.full).toMatch(/^\/api\/img\//);
      expect((await h.client().req(st.round.scene.full)).status).toBe(200);   // big screen / any phone can load it
      expect((await h.client().req(st.round.scene.thumb)).status).toBe(200);
      seen.push(st.round.title);
      await act(host, code, 'end');
    }
    expect(seen.sort()).toEqual(['Marina at sunrise', 'Office party']);
    // the judge's copy is never public
    const [turn] = await h.db.query<any>(`SELECT reference_judge_image_id FROM round_configs WHERE bank_item LIKE 'lib:%' LIMIT 1`);
    expect((await h.client().req(`/api/img/${turn.reference_judge_image_id}`)).status).toBe(403);

    // removing a photo takes it off the wheel
    lib = (await host.json(`/api/events/${code}/host/scenes`)).body;
    const office = lib.photos.find((p: any) => p.title === 'Office party');
    await host.json(`/api/events/${code}/host/scenes/${office.id}`, { method: 'PATCH', json: { active: false } });
    await act(host, code, 'spin1');
    const st = (await team.json(`/api/events/${code}/state`)).body;
    expect(st.round.title).toBe('Marina at sunrise');
    expect(st.round.wheel).toHaveLength(1);

    // the library is still there for the next event
    const next = await host.json('/api/host/start', { method: 'POST', json: { name: 'Next batch', teams: 1 } });
    expect((await host.json(`/api/events/${next.body.code}/host/scenes`)).body.photos.map((p: any) => p.title)).toEqual(['Marina at sunrise']);
  });

  it('judges against the photo and catches a re-upload of it; memories include the original', async () => {
    const h = await makeHarness();
    const { host, code } = await setup(h);
    const a = await photoForm('Marina sunrise', '#ff9900');
    await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: a.fd });
    const team = h.client();
    await team.json(`/api/events/${code}/register-team`, { method: 'POST', json: { teamName: 'Pixel Pirates', leadName: 'Asha K', members: [], pin: '4826' } });
    await addSelfie(team, code);
    await h.db.query(`UPDATE host_settings SET max_submissions_per_round=3`);
    await act(host, code, 'spin1');
    await skipPreview(h);
    // uploading the host's own photo is held for review without an AI call
    const fd = await submitForm(a.judge);
    const r = await team.json(`/api/events/${code}/submit`, { method: 'POST', body: fd });
    expect(r.body.flags).toContain('reference_copy');
    expect(r.body.status).toBe('needs_review');
    // a real attempt is judged against the host's photo
    const r3 = await team.json(`/api/events/${code}/submit`, { method: 'POST', body: await submitForm(await webp('#aa5500')) });
    expect(r3.status).toBe(200);
    h.calls.length = 0;
    await h.drain();
    expect(h.calls.length).toBe(1);
    await act(host, code, 'end');
    expect((await act(host, code, 'final')).status).toBe(200);
    const key = (await team.json(`/api/events/${code}/team`)).body.memoryKey;
    const m = (await h.client().json(`/api/memories/${key}`)).body;
    expect(m.spins[0].sceneUrl).toMatch(/^\/api\/img\//);
    expect(m.spins[0].title).toBe('Marina sunrise');
    expect((await h.client().req(m.spins[0].sceneUrl)).status).toBe(200);
  });

  it('holds up to 15 photos and every spin stays within them, all 15 on the wheel', async () => {
    const h = await makeHarness();
    const { host, code } = await setup(h);
    for (let i = 0; i < 15; i++) {
      const r = await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: (await photoForm(null, `#${(i * 16 + 15).toString(16).padStart(2, '0')}3366`)).fd });
      expect(r.status).toBe(200);
      expect(r.body.title).toBe(`Image ${i + 1}`);
    }
    const sixteenth = await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: (await photoForm('One too many', '#123456')).fd });
    expect(sixteenth.status).toBe(409);
    expect(sixteenth.body.error).toContain('15');
    const lib = (await host.json(`/api/events/${code}/host/scenes`)).body;
    expect(lib.photos).toHaveLength(15);
    expect(lib.photos.map((p: any) => p.title)).toEqual(Array.from({ length: 15 }, (_, i) => `Image ${i + 1}`));
    expect(lib.max).toBe(15);
    const mine = new Set(lib.photos.map((p: any) => `lib:${p.id}`));
    const landed = new Set<string>();
    for (let i = 0; i < 15; i++) {
      expect((await act(host, code, 'spin1')).status).toBe(200);
      const st = (await host.json(`/api/events/${code}/state`)).body;
      expect(st.round.wheel).toHaveLength(15);
      expect(st.round.wheel.every((w: any) => mine.has(w.id))).toBe(true);
      expect(mine.has(st.round.sceneId)).toBe(true);
      landed.add(st.round.sceneId);
      await act(host, code, 'end');
    }
    expect(landed.size).toBe(15); // every photo once before any repeat
    // removing Image 4 frees a slot, and the next upload becomes Image 4 again
    await host.json(`/api/events/${code}/host/scenes/${lib.photos[3].id}`, { method: 'PATCH', json: { active: false } });
    const again = await host.json(`/api/events/${code}/host/scenes`, { method: 'POST', body: (await photoForm(null, '#654321')).fd });
    expect(again.body.title).toBe('Image 4');
    const after = (await host.json(`/api/events/${code}/host/scenes`)).body.photos.map((p: any) => p.title);
    expect(after).toEqual(Array.from({ length: 15 }, (_, i) => `Image ${i + 1}`));
  });

  it('with no photos the built-in scenes are used, as before', async () => {
    const h = await makeHarness();
    const { host, code } = await setup(h);
    await act(host, code, 'spin1');
    const st = (await h.client().json(`/api/events/${code}/state`)).body;
    expect(ROUND1_SCENES.map((s) => s.id)).toContain(st.round.sceneId);
    expect(st.round.scene.full).toBe(`/bank/${st.round.sceneId}.webp`);
    expect(st.round.wheel).toHaveLength(ROUND1_SCENES.length);
  });
});
