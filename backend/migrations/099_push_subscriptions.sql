CREATE TABLE push_subscriptions (
    endpoint TEXT PRIMARY KEY,

    user_id UUID NOT NULL
        REFERENCES users(id)
        ON DELETE CASCADE,

    match_id VARCHAR(50) NOT NULL
        REFERENCES matches(id)
        ON DELETE CASCADE,

    p256dh VARCHAR(87) NOT NULL,

    auth VARCHAR(22) NOT NULL,

    last_seq INTEGER NOT NULL
        CHECK (last_seq >= 0),

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    CHECK (
        LENGTH(endpoint) BETWEEN 1 AND 2048
    )
);

CREATE INDEX idx_push_subscriptions_match
    ON push_subscriptions(match_id);

CREATE INDEX idx_push_subscriptions_user
    ON push_subscriptions(user_id, match_id);

CREATE INDEX idx_balls_wicket_push
    ON balls(match_id, seq)
    WHERE is_wicket = TRUE;
