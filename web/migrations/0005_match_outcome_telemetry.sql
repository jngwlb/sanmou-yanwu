CREATE TABLE IF NOT EXISTS "match_outcome_telemetry" (
    "id"                INTEGER PRIMARY KEY AUTOINCREMENT,
    "event_id"          TEXT NOT NULL UNIQUE,
    "session_id"        TEXT NOT NULL,
    "client_ts"         TEXT NOT NULL,
    "received_at"       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage"             INTEGER NOT NULL CHECK ("stage" IN (6, 8, 10)),
    "schema_version"    INTEGER NOT NULL CHECK ("schema_version" = 1),
    "model_version"     TEXT NOT NULL,
    "catalog_version"   TEXT NOT NULL,
    "outcomes_json"     TEXT NOT NULL CHECK (json_valid("outcomes_json") AND json_array_length("outcomes_json") = 3),
    "pairings_json"     TEXT NOT NULL CHECK (json_valid("pairings_json") AND json_array_length("pairings_json") = 3),
    "adopted"           TEXT NOT NULL CHECK ("adopted" IN ('yes', 'no', 'unknown')),
    UNIQUE ("session_id", "stage")
);
