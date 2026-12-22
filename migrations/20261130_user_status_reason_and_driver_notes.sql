-- Admin moderation: account status reason + driver verification notes
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS status_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ NULL;

ALTER TABLE driver_profiles
  ADD COLUMN IF NOT EXISTS verification_notes TEXT NULL;
