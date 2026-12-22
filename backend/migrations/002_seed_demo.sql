-- =====================================================
-- Migration 002: Seed simulated demo match
-- =====================================================

INSERT INTO teams (id, name, short_name)
VALUES
    ('india', 'India', 'IND'),
    ('australia', 'Australia', 'AUS');


-- India squad (fictional demo players)

INSERT INTO players (team_id, name)
VALUES
    ('india', 'Aarav Sharma'),
    ('india', 'Vihaan Patel'),
    ('india', 'Arjun Mehta'),
    ('india', 'Kabir Singh'),
    ('india', 'Aditya Verma'),
    ('india', 'Rohan Gupta'),
    ('india', 'Ishaan Rao'),
    ('india', 'Dev Kumar'),
    ('india', 'Kunal Shah'),
    ('india', 'Yash Joshi'),
    ('india', 'Dhruv Nair');


-- Australia squad (fictional demo players)

INSERT INTO players (team_id, name)
VALUES
    ('australia', 'Oliver Wilson'),
    ('australia', 'Jack Miller'),
    ('australia', 'Noah Smith'),
    ('australia', 'Henry Taylor'),
    ('australia', 'Leo Brown'),
    ('australia', 'James Clark'),
    ('australia', 'Lucas White'),
    ('australia', 'Charlie Hall'),
    ('australia', 'Thomas King'),
    ('australia', 'Oscar Green'),
    ('australia', 'William Scott');


-- Always-live demo match

INSERT INTO matches (
    id,
    title,
    team_a_id,
    team_b_id,
    status,
    current_cycle,
    current_innings,
    last_seq,
    overs_limit
)
VALUES (
    'demo',
    'India vs Australia - Live Simulation',
    'india',
    'australia',
    'live',
    1,
    1,
    0,
    20
);


-- First innings

INSERT INTO innings (
    match_id,
    cycle,
    innings_number,
    batting_team_id,
    bowling_team_id,
    status
)
VALUES (
    'demo',
    1,
    1,
    'india',
    'australia',
    'active'
);
