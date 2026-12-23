CREATE TABLE ai_provider_state (
    model TEXT PRIMARY KEY,

    cooldown_until TIMESTAMPTZ NOT NULL
        DEFAULT '-infinity'::timestamptz
);

CREATE TABLE ai_provider_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    model TEXT NOT NULL
        REFERENCES ai_provider_state(model)
        ON DELETE CASCADE,

    purpose TEXT NOT NULL CHECK (
        purpose IN (
            'commentary',
            'summary',
            'qa',
            'chat'
        )
    ),

    requested_at TIMESTAMPTZ NOT NULL
        DEFAULT clock_timestamp()
);

CREATE INDEX ai_provider_requests_model_time_idx
    ON ai_provider_requests (model, requested_at);
