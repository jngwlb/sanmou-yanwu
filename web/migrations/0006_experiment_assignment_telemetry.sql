CREATE TABLE IF NOT EXISTS "experiment_assignment_telemetry" (
    "id"                INTEGER PRIMARY KEY AUTOINCREMENT,
    "event_id"          TEXT NOT NULL UNIQUE,
    "session_id"        TEXT NOT NULL UNIQUE,
    "client_ts"         TEXT NOT NULL,
    "received_at"       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "schema_version"    INTEGER NOT NULL CHECK ("schema_version" = 1),
    "experiment_id"     TEXT NOT NULL CHECK ("experiment_id" = 'lineup-quality-v1'),
    "experiment_group"  TEXT NOT NULL CHECK ("experiment_group" IN ('legacy', 'optimized')),
    "model_version"     TEXT NOT NULL,
    "catalog_version"   TEXT NOT NULL
);
