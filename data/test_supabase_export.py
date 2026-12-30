from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from build_telemetry_data import build
from export_supabase_telemetry import PAGE_SIZE, TABLES
from test_build_telemetry_data import _event, _write_catalog

ROOT = Path(__file__).resolve().parent.parent
SERVICE_KEY = "sb_secret_test-key"


class SupabaseHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        table = urlsplit(self.path).path.rsplit("/", 1)[-1]
        if self.headers.get("apikey") != SERVICE_KEY or self.headers.get("Authorization") is not None:
            self.send_error(401)
            return
        offset = int(self.headers.get("Range", "0-999").split("-", 1)[0])
        rows = self.server.telemetry_rows[table][offset:offset + PAGE_SIZE]
        payload = json.dumps(rows).encode("utf-8")
        self.send_response(200 if len(self.server.telemetry_rows[table]) <= PAGE_SIZE else 206)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, format: str, *args: object) -> None:
        return


class SupabaseExportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.database_path, self.catalog_version = _write_catalog(self.directory)
        round_values = _event(self.catalog_version, round_number=6)
        round_row = dict(zip(TABLES["round_telemetry"]["columns"], round_values, strict=True))
        round_row["id"] = 1
        match_row = {
            "id": 1,
            "event_id": "00000000-0000-4000-8000-000000000002",
            "session_id": round_row["session_id"],
            "client_ts": round_row["client_ts"],
            "received_at": round_row["received_at"],
            "stage": 6,
            "schema_version": 1,
            "model_version": round_row["model_version"],
            "catalog_version": self.catalog_version,
            "outcomes_json": json.dumps(["win", "win", "loss"]),
            "pairings_json": json.dumps([1, 2, 3]),
            "adopted": "yes",
        }
        assignment_row = {
            "id": 1,
            "event_id": "00000000-0000-4000-8000-000000000003",
            "session_id": round_row["session_id"],
            "client_ts": round_row["client_ts"],
            "received_at": round_row["received_at"],
            "schema_version": 1,
            "experiment_id": "lineup-quality-v1",
            "experiment_group": "optimized",
            "model_version": round_row["model_version"],
            "catalog_version": self.catalog_version,
        }
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), SupabaseHandler)
        self.server.telemetry_rows = {
            "round_telemetry": [round_row],
            "match_outcome_telemetry": [match_row],
            "experiment_assignment_telemetry": [assignment_row],
        }
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temporary.cleanup()

    def test_command_exports_real_sql_and_builds_grouped_public_rates(self) -> None:
        export_dir = self.directory / "private-exports"
        environment = {
            **os.environ,
            "PYTHONUTF8": "1",
            "SUPABASE_URL": f"http://127.0.0.1:{self.server.server_port}",
            "SUPABASE_SERVICE_ROLE_KEY": SERVICE_KEY,
        }
        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "data/export_supabase_telemetry.py"),
                "--output-dir",
                str(export_dir),
            ],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn(SERVICE_KEY, result.stdout + result.stderr)

        telemetry_path = self.directory / "telemetry.json"
        matches_path = self.directory / "matches.json"
        build(
            export_dir / "round_telemetry.sql",
            self.database_path,
            telemetry_path,
            matches_export_path=export_dir / "match_outcome_telemetry.sql",
            matches_output_path=matches_path,
            assignments_export_path=export_dir / "experiment_assignment_telemetry.sql",
        )
        artifact = json.loads(matches_path.read_text(encoding="utf-8"))
        self.assertEqual(artifact["experiments"]["assignment_count"], 1)
        stage_six = next(row for row in artifact["experiments"]["rows"] if row["stage"] == 6)
        legacy, optimized = stage_six["groups"]
        self.assertEqual(legacy["assignment_count"], 0)
        self.assertIsNone(legacy["qualification_rate"])
        self.assertEqual(optimized["assignment_count"], 1)
        self.assertEqual(optimized["eligible_session_count"], 1)
        self.assertEqual(optimized["eligible_submission_count"], 1)
        self.assertEqual(optimized["known_match_count"], 1)
        self.assertEqual(optimized["qualification_rate"], 1.0)
        self.assertIsNone(stage_six["comparison"])
        self.assertNotIn(SERVICE_KEY, matches_path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
