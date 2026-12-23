-- Persistent cricket simulation state.
-- Allows the simulator to resume after a server restart.

CREATE TABLE innings_simulation_state (
    innings_id UUID PRIMARY KEY
        REFERENCES innings(id)
        ON DELETE CASCADE,

    batting_order UUID[] NOT NULL,

    bowling_order UUID[] NOT NULL,

    striker_id UUID
        REFERENCES players(id),

    non_striker_id UUID
        REFERENCES players(id),

    next_batter_index SMALLINT NOT NULL DEFAULT 3,

    bowler_index SMALLINT NOT NULL DEFAULT 1,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT simulation_batting_order_size
        CHECK (
            cardinality(batting_order) = 11
            AND array_lower(batting_order, 1) = 1
            AND array_position(
                batting_order,
                NULL::UUID
            ) IS NULL
        ),

    CONSTRAINT simulation_bowling_order_size
        CHECK (
            cardinality(bowling_order) = 5
            AND array_lower(bowling_order, 1) = 1
            AND array_position(
                bowling_order,
                NULL::UUID
            ) IS NULL
        ),

    CONSTRAINT simulation_next_batter_range
        CHECK (
            next_batter_index BETWEEN 3 AND 12
        ),

    CONSTRAINT simulation_bowler_index_range
        CHECK (
            bowler_index BETWEEN 1 AND 5
        ),

    CONSTRAINT simulation_distinct_batters
        CHECK (
            striker_id IS NULL
            OR non_striker_id IS NULL
            OR striker_id <> non_striker_id
        ),

    CONSTRAINT simulation_striker_in_order
        CHECK (
            striker_id IS NULL
            OR striker_id = ANY(batting_order)
        ),

    CONSTRAINT simulation_non_striker_in_order
        CHECK (
            non_striker_id IS NULL
            OR non_striker_id = ANY(batting_order)
        )
);

-- Match sequence lookups are already protected
-- by the unique constraint in migration 001.

-- Initialize simulation state for the seeded
-- active demo innings.

WITH player_orders AS (
    SELECT
        i.id AS innings_id,

        ARRAY(
            SELECT p.id
            FROM players p
            WHERE p.team_id = i.batting_team_id
            ORDER BY p.name, p.id
        ) AS batting_order,

        ARRAY(
            SELECT p.id
            FROM players p
            WHERE p.team_id = i.bowling_team_id
            ORDER BY p.name, p.id
            LIMIT 5
        ) AS bowling_order

    FROM innings i

    WHERE i.match_id = 'demo'
      AND i.status = 'active'
      AND i.legal_balls = 0
      AND i.runs = 0
      AND i.wickets = 0
)

INSERT INTO innings_simulation_state (
    innings_id,
    batting_order,
    bowling_order,
    striker_id,
    non_striker_id,
    next_batter_index,
    bowler_index
)

SELECT
    innings_id,
    batting_order,
    bowling_order,
    batting_order[1],
    batting_order[2],
    3,
    1

FROM player_orders;

-- Ensure the seeded active innings has a state row.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM innings i
        WHERE i.match_id = 'demo'
          AND i.status = 'active'
          AND NOT EXISTS (
              SELECT 1
              FROM innings_simulation_state s
              WHERE s.innings_id = i.id
          )
    ) THEN
        RAISE EXCEPTION
            'Active demo innings simulation state is missing';
    END IF;
END;
$$;