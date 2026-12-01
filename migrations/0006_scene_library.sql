-- v2.4: the host's own Round 1 photos (up to 15). The library is shared by every event, so photos uploaded once
-- are there for the next event too. Spins pick only from these photos; the built-in scenes are used only when there are none.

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

-- what each spin shows: the picked scene's image URLs, and the photos on that spin's wheel
ALTER TABLE round_configs ADD COLUMN IF NOT EXISTS scene jsonb;   -- {"full": url, "thumb": url}
ALTER TABLE round_configs ADD COLUMN IF NOT EXISTS wheel jsonb;   -- [{"id": key, "thumb": url}, …] (max 15)
