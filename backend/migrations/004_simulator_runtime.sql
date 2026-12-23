-- Persistent runtime state for the cricket simulator.

ALTER TABLE innings_simulation_state
ADD COLUMN free_hit BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE matches
ADD COLUMN next_ball_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX matches_live_next_ball_idx
ON matches (next_ball_at)
WHERE status = 'live';