-- Reviewed links only. Immutable per project and export day, separate from measurements.
CREATE TABLE IF NOT EXISTS radar_github_reviews (
    profile text NOT NULL,
    external_id bigint NOT NULL CHECK (external_id>0),
    day date NOT NULL,
    slug text NOT NULL,
    entries jsonb NOT NULL CHECK (jsonb_typeof(entries)='array' AND jsonb_array_length(entries) BETWEEN 1 AND 16),
    PRIMARY KEY (profile,external_id,day)
);
