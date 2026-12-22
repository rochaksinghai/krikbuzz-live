-- =====================================================
-- KRIKBUZZ LIVE
-- Migration 001: Initial database schema
-- PostgreSQL 17
-- =====================================================

-- 1. USERS

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,

    role VARCHAR(10) NOT NULL DEFAULT 'fan'
        CHECK (role IN ('fan', 'admin')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (email = LOWER(email)),
    CHECK (LENGTH(TRIM(name)) > 0)
);


-- 2. TEAMS

CREATE TABLE teams (
    id VARCHAR(30) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    short_name VARCHAR(10) NOT NULL UNIQUE
);


-- 3. PLAYERS

CREATE TABLE players (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    team_id VARCHAR(30) NOT NULL
        REFERENCES teams(id),

    name VARCHAR(100) NOT NULL,

    UNIQUE (team_id, name)
);


-- 4. MATCHES

CREATE TABLE matches (
    id VARCHAR(50) PRIMARY KEY,
    title VARCHAR(200) NOT NULL,

    team_a_id VARCHAR(30) NOT NULL
        REFERENCES teams(id),

    team_b_id VARCHAR(30) NOT NULL
        REFERENCES teams(id),

    status VARCHAR(20) NOT NULL DEFAULT 'live'
        CHECK (status IN ('scheduled', 'live', 'completed')),

    current_cycle INTEGER NOT NULL DEFAULT 1
        CHECK (current_cycle >= 1),

    current_innings SMALLINT NOT NULL DEFAULT 1
        CHECK (current_innings IN (1, 2)),

    last_seq INTEGER NOT NULL DEFAULT 0
        CHECK (last_seq >= 0),

    overs_limit SMALLINT NOT NULL DEFAULT 20
        CHECK (overs_limit BETWEEN 1 AND 50),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (team_a_id <> team_b_id)
);


-- 5. INNINGS

CREATE TABLE innings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    match_id VARCHAR(50) NOT NULL
        REFERENCES matches(id),

    cycle INTEGER NOT NULL
        CHECK (cycle >= 1),

    innings_number SMALLINT NOT NULL
        CHECK (innings_number IN (1, 2)),

    batting_team_id VARCHAR(30) NOT NULL
        REFERENCES teams(id),

    bowling_team_id VARCHAR(30) NOT NULL
        REFERENCES teams(id),

    runs INTEGER NOT NULL DEFAULT 0
        CHECK (runs >= 0),

    wickets SMALLINT NOT NULL DEFAULT 0
        CHECK (wickets BETWEEN 0 AND 10),

    legal_balls INTEGER NOT NULL DEFAULT 0
        CHECK (legal_balls >= 0),

    target_runs INTEGER
        CHECK (target_runs > 0),

    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('pending', 'active', 'completed')),

    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    UNIQUE (match_id, cycle, innings_number),
    UNIQUE (id, match_id),

    CHECK (batting_team_id <> bowling_team_id)
);


-- 6. BALLS

CREATE TABLE balls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    match_id VARCHAR(50) NOT NULL
        REFERENCES matches(id),

    innings_id UUID NOT NULL,

    seq INTEGER NOT NULL
        CHECK (seq > 0),

    over_number INTEGER NOT NULL
        CHECK (over_number >= 0),

    ball_number SMALLINT NOT NULL
        CHECK (ball_number BETWEEN 1 AND 6),

    batter_id UUID NOT NULL
        REFERENCES players(id),

    bowler_id UUID NOT NULL
        REFERENCES players(id),

    batter_runs SMALLINT NOT NULL DEFAULT 0
        CHECK (batter_runs BETWEEN 0 AND 6),

    extra_runs SMALLINT NOT NULL DEFAULT 0
        CHECK (extra_runs >= 0),

    extra_type VARCHAR(15) NOT NULL DEFAULT 'none'
        CHECK (
            extra_type IN (
                'none',
                'wide',
                'no_ball',
                'bye',
                'leg_bye'
            )
        ),

    total_runs INTEGER GENERATED ALWAYS AS
        (batter_runs + extra_runs) STORED,

    is_legal BOOLEAN NOT NULL DEFAULT TRUE,
    is_wicket BOOLEAN NOT NULL DEFAULT FALSE,

    wicket_type VARCHAR(30),

    dismissed_player_id UUID
        REFERENCES players(id),

    score_runs INTEGER NOT NULL
        CHECK (score_runs >= 0),

    score_wickets SMALLINT NOT NULL
        CHECK (score_wickets BETWEEN 0 AND 10),

    score_legal_balls INTEGER NOT NULL
        CHECK (score_legal_balls >= 0),

    commentary TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (match_id, seq),

    FOREIGN KEY (innings_id, match_id)
        REFERENCES innings(id, match_id),

    CHECK (
        is_legal = (
            extra_type NOT IN ('wide', 'no_ball')
        )
    ),

    CHECK (
        (extra_type = 'none' AND extra_runs = 0)
        OR
        (extra_type <> 'none' AND extra_runs > 0)
    ),

    CHECK (
        extra_type NOT IN ('wide', 'bye', 'leg_bye')
        OR batter_runs = 0
    ),

    CHECK (
        (
            is_wicket = TRUE
            AND wicket_type IS NOT NULL
            AND dismissed_player_id IS NOT NULL
        )
        OR
        (
            is_wicket = FALSE
            AND wicket_type IS NULL
            AND dismissed_player_id IS NULL
        )
    )
);


-- 7. PREDICTIONS

CREATE TABLE predictions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES users(id),

    match_id VARCHAR(50) NOT NULL
        REFERENCES matches(id),

    innings_id UUID NOT NULL,

    over_number INTEGER NOT NULL
        CHECK (over_number >= 0),

    bucket VARCHAR(10) NOT NULL
        CHECK (bucket IN ('0-5', '6-10', '11+')),

    status VARCHAR(15) NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'locked',
                'scored',
                'void'
            )
        ),

    points SMALLINT NOT NULL DEFAULT 0
        CHECK (points IN (0, 3, 10)),

    actual_runs INTEGER
        CHECK (actual_runs >= 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_at TIMESTAMPTZ,
    scored_at TIMESTAMPTZ,

    FOREIGN KEY (innings_id, match_id)
        REFERENCES innings(id, match_id),

    UNIQUE (user_id, innings_id, over_number),

    CHECK (
        status = 'scored' OR points = 0
    ),

    CHECK (
        status <> 'scored'
        OR (
            actual_runs IS NOT NULL
            AND scored_at IS NOT NULL
        )
    )
);


-- 8. CHAT MESSAGES

CREATE TABLE chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    match_id VARCHAR(50) NOT NULL
        REFERENCES matches(id),

    user_id UUID NOT NULL
        REFERENCES users(id),

    text VARCHAR(500) NOT NULL,

    moderation_status VARCHAR(15) NOT NULL
        DEFAULT 'approved'
        CHECK (
            moderation_status IN ('approved', 'blocked')
        ),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (LENGTH(TRIM(text)) BETWEEN 1 AND 500)
);


-- 9. ASYNCHRONOUS AI JOBS

CREATE TABLE ai_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    job_type VARCHAR(30) NOT NULL
        CHECK (
            job_type IN (
                'ball_commentary',
                'innings_summary'
            )
        ),

    ball_id UUID REFERENCES balls(id),

    innings_id UUID REFERENCES innings(id),

    status VARCHAR(15) NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'processing',
                'completed',
                'failed'
            )
        ),

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    locked_at TIMESTAMPTZ,

    last_error TEXT,
    result TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    CHECK (
        (
            job_type = 'ball_commentary'
            AND ball_id IS NOT NULL
            AND innings_id IS NULL
        )
        OR
        (
            job_type = 'innings_summary'
            AND innings_id IS NOT NULL
            AND ball_id IS NULL
        )
    )
);


-- =====================================================
-- INDEXES
-- =====================================================

CREATE INDEX idx_players_team
    ON players(team_id);

CREATE UNIQUE INDEX idx_innings_one_active
    ON innings(match_id)
    WHERE status = 'active';

CREATE INDEX idx_balls_innings_over
    ON balls(innings_id, over_number, seq);

CREATE INDEX idx_balls_batter
    ON balls(innings_id, batter_id);

CREATE INDEX idx_predictions_settlement
    ON predictions(innings_id, over_number, status);

CREATE INDEX idx_predictions_leaderboard
    ON predictions(match_id, user_id)
    INCLUDE (points)
    WHERE status = 'scored';

CREATE INDEX idx_chat_match_created
    ON chat_messages(match_id, created_at DESC);

CREATE INDEX idx_chat_user_created
    ON chat_messages(user_id, created_at DESC);

CREATE INDEX idx_ai_jobs_pending
    ON ai_jobs(available_at, created_at)
    WHERE status = 'pending';

CREATE UNIQUE INDEX idx_ai_jobs_ball_unique
    ON ai_jobs(ball_id)
    WHERE job_type = 'ball_commentary';

CREATE UNIQUE INDEX idx_ai_jobs_innings_unique
    ON ai_jobs(innings_id)
    WHERE job_type = 'innings_summary';
