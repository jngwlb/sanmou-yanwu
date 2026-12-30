from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_build_telemetry_data import _event, _write_catalog, _write_export

ROOT = Path(__file__).resolve().parent.parent
MATCH_MIGRATION = ROOT / "web/migrations/0005_match_outcome_telemetry.sql"
ASSIGNMENT_MIGRATION = ROOT / "web/migrations/0006_experiment_assignment_telemetry.sql"
INSERT_MATCH = """
INSERT INTO match_outcome_telemetry (
    event_id, session_id, client_ts, stage, schema_version, model_version,
    catalog_version, outcomes_json, pairings_json, adopted
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""
INSERT_ASSIGNMENT = """
INSERT INTO experiment_assignment_telemetry (
    event_id, session_id, client_ts, schema_version, experiment_id,
    experiment_group, model_version, catalog_version
) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
"""


def _assignment_event(catalog_version: str, suffix: int, group: str) -> tuple:
    return (
        f"30000000-0000-4000-8000-{suffix:012d}",
        f"10000000-0000-4000-8000-{suffix:012d}",
        "2026-12-30T10:20:30.123Z",
        1,
        "lineup-quality-v1",
        group,
        "2:0000000000000001",
        catalog_version,
    )


def _match_event(
    catalog_version: str,
    suffix: int,
    *,
    outcomes: list[str],
    adopted: str = "unknown",
    pairings: list[int] | None = None,
) -> tuple:
    return (
        f"20000000-0000-4000-8000-{suffix:012d}",
        f"10000000-0000-4000-8000-{suffix:012d}",
        "2026-12-30T10:20:30.123Z",
        6,
        1,
        "2:0000000000000001",
        catalog_version,
        json.dumps(outcomes),
        json.dumps(pairings or [0, 0, 0]),
        adopted,
    )


def _write_matches(path: Path, rows: list[tuple]) -> None:
    connection = sqlite3.connect(":memory:")
    connection.executescript(MATCH_MIGRATION.read_text(encoding="utf-8"))
    connection.executemany(INSERT_MATCH, rows)
    path.write_text("\n".join(connection.iterdump()) + "\n", encoding="utf-8")
    connection.close()


def _write_assignments(path: Path, rows: list[tuple]) -> None:
    connection = sqlite3.connect(":memory:")
    connection.executescript(ASSIGNMENT_MIGRATION.read_text(encoding="utf-8"))
    connection.executemany(INSERT_ASSIGNMENT, rows)
    path.write_text("\n".join(connection.iterdump()) + "\n", encoding="utf-8")
    connection.close()


class MatchOutcomeCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.database_path, self.catalog_version = _write_catalog(self.directory)
        self.round_path = self.directory / "rounds.sql"
        self.match_path = self.directory / "matches.sql"
        self.assignment_path = self.directory / "assignments.sql"
        self.output_path = self.directory / "telemetry.json"
        self.match_output_path = self.directory / "matches.json"

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _run_cli(self) -> dict:
        command = [
            sys.executable,
            str(ROOT / "data/build_telemetry_data.py"),
            str(self.round_path),
            "--database",
            str(self.database_path),
            "--output",
            str(self.output_path),
            "--matches-export",
            str(self.match_path),
            "--matches-output",
            str(self.match_output_path),
        ]
        if self.assignment_path.exists():
            command.extend(["--assignments-export", str(self.assignment_path)])
        subprocess.run(
            command,
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        return json.loads(self.match_output_path.read_text(encoding="utf-8"))

    def test_cli_builds_versioned_rates_and_newcombe_interval(self) -> None:
        rounds = [
            _event(self.catalog_version, suffix=index, round_number=6)
            for index in range(1, 21)
        ]
        matches = [
            _match_event(
                self.catalog_version,
                index,
                outcomes=["win", "win", "unknown"] if index <= 10 else ["loss", "loss", "unknown"],
                adopted="yes" if index <= 10 else "no",
                pairings=[2, 3, 1],
            )
            for index in range(1, 21)
        ]
        matches.append(_match_event(self.catalog_version, 21, outcomes=["unknown"] * 3))
        _write_export(self.round_path, rounds)
        _write_matches(self.match_path, matches)

        artifact = self._run_cli()
        row = artifact["rows"][0]
        self.assertEqual(artifact["summary"]["submission_count"], 21)
        self.assertEqual(artifact["summary"]["known_match_count"], 20)
        self.assertEqual(row["eligible_session_count"], 20)
        self.assertEqual(row["eligible_submission_count"], 20)
        self.assertEqual(row["backfill_rate"], 1)
        self.assertEqual(row["match_win_rate"], 0.5)
        self.assertEqual(row["match_score_rate"], 0.5)
        self.assertEqual(row["team_win_rate"], 0.5)
        self.assertEqual(row["team_loss_rate"], 0.5)
        self.assertEqual(row["team_draw_rate"], 0)
        self.assertEqual(row["adoption_rate"], 0.5)
        self.assertEqual(row["comparison"]["method"], "newcombe_wilson_95")
        self.assertEqual(row["comparison"]["difference"], 1)
        self.assertLess(row["comparison"]["ci95_low"], 1)
        self.assertEqual(row["comparison"]["ci95_high"], 1)
        serialized = json.dumps(artifact)
        self.assertNotIn("session_id", serialized)
        self.assertNotIn("event_id", serialized)

    def test_cli_keeps_unknown_results_and_missing_denominators_null(self) -> None:
        _write_export(self.round_path, [])
        _write_matches(
            self.match_path,
            [
                _match_event(self.catalog_version, 2, outcomes=["unknown"] * 3),
                _match_event(
                    self.catalog_version,
                    3,
                    outcomes=["win", "loss", "draw"],
                    pairings=[1, 1, 0],
                ),
            ],
        )

        artifact = self._run_cli()
        row = artifact["rows"][0]
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)
        self.assertEqual(row["submission_count"], 1)
        self.assertEqual(row["eligible_submission_count"], 0)
        self.assertIsNone(row["backfill_rate"])
        self.assertEqual(row["known_match_count"], 0)
        self.assertIsNone(row["match_win_rate"])
        self.assertIsNone(row["team_win_rate"])
        self.assertIsNone(row["adoption_rate"])
        self.assertIsNone(row["comparison"])

    def test_cli_compares_randomized_whole_match_groups(self) -> None:
        rounds = [
            _event(self.catalog_version, suffix=index, round_number=6)
            for index in range(1, 21)
        ]
        matches = [
            _match_event(
                self.catalog_version,
                index,
                outcomes=["win", "win", "unknown"]
                if index <= 10
                else ["loss", "loss", "unknown"],
                pairings=[2, 3, 1],
            )
            for index in range(1, 21)
        ]
        assignments = [
            _assignment_event(
                self.catalog_version,
                index,
                "legacy" if index <= 10 else "optimized",
            )
            for index in range(1, 21)
        ]
        _write_export(self.round_path, rounds)
        _write_matches(self.match_path, matches)
        _write_assignments(self.assignment_path, assignments)

        artifact = self._run_cli()
        experiment = artifact["experiments"]
        self.assertEqual(experiment["assignment_count"], 20)
        self.assertEqual(len(experiment["rows"]), 3)
        stage_six = experiment["rows"][0]
        legacy, optimized = stage_six["groups"]
        self.assertEqual(stage_six["stage"], 6)
        self.assertEqual(legacy["assignment_count"], 10)
        self.assertEqual(optimized["assignment_count"], 10)
        self.assertEqual(legacy["eligible_session_count"], 10)
        self.assertEqual(legacy["backfill_rate"], 1)
        self.assertEqual(legacy["qualification_rate"], 1)
        self.assertEqual(optimized["qualification_rate"], 0)
        self.assertEqual(len(legacy["match_win_ci95"]), 2)
        self.assertEqual(stage_six["comparison"]["method"], "newcombe_wilson_95")
        self.assertEqual(stage_six["comparison"]["difference"], -1)
        self.assertLess(stage_six["comparison"]["ci95_low"], -1 + 1)
        self.assertIsNone(experiment["rows"][1]["comparison"])
        self.assertIsNone(experiment["rows"][2]["groups"][0]["match_win_rate"])
        serialized = json.dumps(experiment)
        self.assertNotIn("session_id", serialized)
        self.assertNotIn("event_id", serialized)

    def test_cli_keeps_assigned_but_unreported_rates_null(self) -> None:
        _write_export(self.round_path, [])
        _write_matches(self.match_path, [])
        _write_assignments(
            self.assignment_path,
            [_assignment_event(self.catalog_version, 1, "legacy")],
        )

        artifact = self._run_cli()
        self.assertEqual(artifact["summary"]["submission_count"], 0)
        experiment = artifact["experiments"]
        self.assertEqual(experiment["assignment_count"], 1)
        self.assertEqual(len(experiment["rows"]), 3)
        for row in experiment["rows"]:
            self.assertEqual(row["groups"][0]["assignment_count"], 1)
            self.assertEqual(row["groups"][0]["known_match_count"], 0)
            self.assertIsNone(row["groups"][0]["match_win_rate"])
            self.assertIsNone(row["groups"][0]["match_win_ci95"])
            self.assertIsNone(row["comparison"])


if __name__ == "__main__":
    unittest.main()
