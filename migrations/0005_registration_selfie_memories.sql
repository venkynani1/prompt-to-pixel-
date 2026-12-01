-- v2.3: one registration per team (details + team selfie → event pass), fixed host password,
-- and post-game memories that teammates open through a share link / QR code.

-- team details captured by the team's representative when they register
ALTER TABLE teams ADD COLUMN IF NOT EXISTS lead_name text CHECK (char_length(lead_name) <= 60);
ALTER TABLE teams ADD COLUMN IF NOT EXISTS members jsonb NOT NULL DEFAULT '[]'::jsonb;   -- other members' names
ALTER TABLE teams ADD COLUMN IF NOT EXISTS college text CHECK (char_length(college) <= 100);
ALTER TABLE teams ADD COLUMN IF NOT EXISTS selfie_image_id uuid REFERENCES images(id);
-- capability key for the team's memories page (shared with teammates by QR); random, unguessable
ALTER TABLE teams ADD COLUMN IF NOT EXISTS memory_key text;
CREATE UNIQUE INDEX IF NOT EXISTS teams_memory_key_uidx ON teams(memory_key) WHERE memory_key IS NOT NULL;

-- team selfies are stored like every other image
ALTER TABLE images DROP CONSTRAINT IF EXISTS images_kind_check;
ALTER TABLE images ADD CONSTRAINT images_kind_check CHECK (kind IN ('reference','submission','judge','thumb','composite','calibration','selfie'));
