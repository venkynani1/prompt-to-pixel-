import type { AppContext } from './context';
import { audit, HttpError } from './game';
import { QuotaError, type ContentType } from './storage';
import { ROUND1_SCENES, sceneUrl } from '../shared/bank';

/** One Round 1 scene the wheel can land on: a built-in bank scene or a photo from the host's library. */
export interface PoolScene {
  key: string;                // bank id, or 'lib:<uuid>'
  title: string;
  full: string;               // URL shown on screens
  thumb: string;              // URL on the wheel
  judgeImageId?: string;      // library photos: the stored 512 px judge copy
}

export const MAX_LIBRARY = 60;
export const WHEEL_SLOTS = 12;
export const LIB_PREFIX = 'lib:';
const img = (id: string) => `/api/img/${id}`;

/** URLs for a spin that was created before scenes were stored on the spin (built-in scenes only). */
export function sceneOf(r: any): { full: string; thumb: string } | null {
  if (r.round_no !== 1 || !r.bank_item) return null;
  if (r.scene) return typeof r.scene === 'string' ? JSON.parse(r.scene) : r.scene;
  return r.bank_item.startsWith(LIB_PREFIX) ? null : { full: sceneUrl(r.bank_item, 'full'), thumb: sceneUrl(r.bank_item, 'thumb') };
}

/** The host's photos (if any), plus the built-in scenes when chosen or when there are no photos. */
export async function scenePool(ctx: AppContext, includeBuiltin: boolean): Promise<PoolScene[]> {
  const lib = await ctx.db.query<any>(`SELECT id, title, image_id, judge_image_id, thumb_image_id FROM scene_library WHERE active ORDER BY created_at`);
  const own: PoolScene[] = lib.map((l) => ({ key: `${LIB_PREFIX}${l.id}`, title: l.title, full: img(l.image_id), thumb: img(l.thumb_image_id), judgeImageId: l.judge_image_id }));
  const builtin: PoolScene[] = ROUND1_SCENES.map((s) => ({ key: s.id, title: s.title, full: sceneUrl(s.id, 'full'), thumb: sceneUrl(s.id, 'thumb') }));
  return own.length && !includeBuiltin ? own : [...own, ...builtin];
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const r = new Uint32Array(1); crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The scenes printed on this spin's wheel: the picked one plus up to 11 others, in random order. */
export function wheelFor(pool: PoolScene[], target: PoolScene) {
  const others = shuffle(pool.filter((p) => p.key !== target.key)).slice(0, WHEEL_SLOTS - 1);
  return shuffle([target, ...others]).map((p) => ({ id: p.key, thumb: p.thumb }));
}

export function cleanTitle(raw: string) {
  const t = raw.normalize('NFKC').replace(/\.(jpe?g|png|webp|heic|gif)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!t) throw new HttpError(400, 'Give the photo a title');
  return t;
}

export interface SceneFiles {
  full: { bytes: Uint8Array; type: ContentType; width?: number; height?: number };
  judge: { bytes: Uint8Array; type: ContentType };
  thumb: { bytes: Uint8Array; type: ContentType };
}

/** Add a photo to the library (compressed in the host's browser: full ≤ ~500 KB, 512 px judge copy, thumbnail). */
export async function addLibraryScene(ctx: AppContext, eventId: string, rawTitle: string, f: SceneFiles) {
  const title = cleanTitle(rawTitle);
  if (f.full.bytes.length > 900_000) throw new HttpError(413, 'Photo too large (max 900 KB after compression)');
  if (f.judge.bytes.length > 250_000 || f.thumb.bytes.length > 120_000) throw new HttpError(413, 'Preview images too large');
  const [{ n }] = await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM scene_library WHERE active`);
  if (n >= MAX_LIBRARY) throw new HttpError(409, `The library holds ${MAX_LIBRARY} photos — remove some first`);
  const [hs] = await ctx.db.query<any>(`SELECT storage_byte_cap, bytea_byte_cap FROM host_settings WHERE event_id=$1`, [eventId]);
  const caps = { storageByteCap: Number(hs.storage_byte_cap), byteaByteCap: Number(hs.bytea_byte_cap) };
  let full, judge, thumb;
  try {
    full = await ctx.images.put({ eventId, kind: 'reference', bytes: f.full.bytes, contentType: f.full.type, width: f.full.width, height: f.full.height }, caps);
    judge = await ctx.images.put({ eventId, kind: 'judge', bytes: f.judge.bytes, contentType: f.judge.type }, caps);
    thumb = await ctx.images.put({ eventId, kind: 'thumb', bytes: f.thumb.bytes, contentType: f.thumb.type }, caps);
  } catch (e) {
    if (e instanceof QuotaError) throw new HttpError(507, 'Storage budget reached');
    throw e;
  }
  const [row] = await ctx.db.query<any>(
    `INSERT INTO scene_library(title,image_id,judge_image_id,thumb_image_id,uploaded_in) VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [title, full.id, judge.id, thumb.id, eventId]);
  await audit(ctx, eventId, 'host', 'scene_added', { id: row.id, title });
  return { id: row.id as string, title };
}

export async function listLibrary(ctx: AppContext, eventId: string) {
  const [rows, [hs]] = await Promise.all([
    ctx.db.query<any>(
      `SELECT sl.id, sl.title, sl.image_id, sl.thumb_image_id, sl.created_at,
              EXISTS(SELECT 1 FROM round_configs r WHERE r.event_id=$1 AND r.bank_item = 'lib:' || sl.id::text AND r.spin_at IS NOT NULL) AS used_here
       FROM scene_library sl WHERE sl.active ORDER BY sl.created_at`, [eventId]),
    ctx.db.query<any>(`SELECT r1_builtin_scenes FROM host_settings WHERE event_id=$1`, [eventId]),
  ]);
  return {
    photos: rows.map((r) => ({ id: r.id, title: r.title, fullUrl: img(r.image_id), thumbUrl: img(r.thumb_image_id), usedHere: r.used_here })),
    builtin: ROUND1_SCENES.map((s) => ({ id: s.id, title: s.title, thumbUrl: sceneUrl(s.id, 'thumb') })),
    includeBuiltin: !!hs?.r1_builtin_scenes,
    max: MAX_LIBRARY,
  };
}

export async function updateLibraryScene(ctx: AppContext, eventId: string, id: string, patch: { title?: string; active?: boolean }) {
  const title = patch.title !== undefined ? cleanTitle(patch.title) : null;
  const done = await ctx.db.query(
    `UPDATE scene_library SET title=coalesce($2,title), active=coalesce($3,active) WHERE id=$1 RETURNING id`, [id, title, patch.active ?? null]);
  if (!done.length) throw new HttpError(404, 'Photo not found');
  await audit(ctx, eventId, 'host', patch.active === false ? 'scene_removed' : 'scene_updated', { id, title });
}
