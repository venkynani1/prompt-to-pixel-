-- v2.5: every registered team gets a 6-digit recovery PIN. Out of the game (phone died, browser closed,
-- another phone)? Scan the QR → Rejoin → type the recovery PIN. The host sees each team's PIN in the console.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS recovery_pin text CHECK (recovery_pin ~ '^[0-9]{6}$');
CREATE UNIQUE INDEX IF NOT EXISTS teams_recovery_pin_uidx ON teams(event_id, recovery_pin) WHERE recovery_pin IS NOT NULL;
