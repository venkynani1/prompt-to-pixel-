-- v2.4: the host's own Round 1 photos. The library is shared by every event, so photos uploaded once
-- are there for the next event too. The next spin picks from these photos (plus the built-in scenes if chosen).

CREATE TABLE IF NOT EXISTS scene_library (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title          text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  image_id       uuid NOT NULL REFERENCES images(id),   -- shown on screens (≤1600 px)
  judge_image_id uuid NOT NULL REFERENCES images(id),   -- 512 px copy the AI judge compares against
  thumb_image_id uuid NOT NULL REFERENCES images(id),   -- wheel + console thumbnails
  active         boolean NOT NULL DEFAULT true,         -- removed photos stay for spins that already used them
  uploaded_in    uuid REFERENCES events(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scene_library_active_idx ON scene_library(active, created_at);

-- include the built-in scenes as well as the host's photos (built-ins are always used when there are no photos)
ALTER TABLE host_settings ADD COLUMN IF NOT EXISTS r1_builtin_scenes boolean NOT NULL DEFAULT false;

-- what each spin shows: the picked scene's image URLs, and the photos on that spin's wheel
ALTER TABLE round_configs ADD COLUMN IF NOT EXISTS scene jsonb;   -- {"full": url, "thumb": url}
ALTER TABLE round_configs ADD COLUMN IF NOT EXISTS wheel jsonb;   -- [{"id": key, "thumb": url}, …] (max 12)
