CREATE TABLE chat_attempts (
    id BIGSERIAL PRIMARY KEY,

    user_id UUID NOT NULL
        REFERENCES users(id),

    attempted_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp()
);

CREATE INDEX idx_chat_attempts_user_time
    ON chat_attempts(user_id, attempted_at);
