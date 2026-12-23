ALTER TABLE balls

ADD COLUMN commentary_source TEXT

CHECK (
    commentary_source IN (
        'gemini',
        'match-data'
    )
);

UPDATE balls

SET commentary_source = 'gemini'

WHERE commentary IS NOT NULL;
