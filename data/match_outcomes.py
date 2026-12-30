from __future__ import annotations

import json
import math
import re
import sqlite3
import uuid
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, Mapping

SCHEMA_VERSION = 1
MIN_COMPARISON_SUPPORT = 10
STAGES = (6, 8, 10)
OUTCOMES = frozenset({"win", "loss", "draw", "unknown"})
ADOPTED = frozenset({"yes", "no", "unknown"})
EXPECTED_COLUMNS = (
    "id",
    "event_id",
    "session_id",
    "client_ts",
    "received_at",
    "stage",
    "schema_version",
    "model_version",
    "catalog_version",
    "outcomes_json",
    "pairings_json",
    "adopted",
)
EXPECTED_ASSIGNMENT_COLUMNS = (
    "id",
    "event_id",
    "session_id",
    "client_ts",
    "received_at",
    "schema_version",
    "experiment_id",
    "experiment_group",
    "model_version",
    "catalog_version",
)
EXPERIMENT_ID = "lineup-quality-v1"
EXPERIMENT_GROUPS = ("legacy", "optimized")
UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
MODEL_RE = re.compile(r"^[1-9]\d*:[0-9a-f]{16}(?::[0-9a-f]{12})?$")


class InvalidMatchOutcomeError(ValueError):
    pass


def _normalized_schema(value: Any) -> str:
    if not isinstance(value, str):
        raise InvalidMatchOutcomeError("match outcome table definition is missing")
    return " ".join(value.rstrip(";").split())


def _read_export(export_path: Path, migration_path: Path) -> sqlite3.Connection:
    try:
        export_sql = export_path.read_text(encoding="utf-8")
        migration_sql = migration_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise InvalidMatchOutcomeError(f"cannot read match outcome SQL: {exc}") from exc
    try:
        connection = sqlite3.connect(":memory:")
        connection.row_factory = sqlite3.Row
        connection.executescript(export_sql)
        objects = connection.execute(
            "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"
        ).fetchall()
        if any(row["type"] not in {"table", "index"} for row in objects) or [
            row["name"] for row in objects if row["type"] == "table"
        ] != ["match_outcome_telemetry"]:
            raise InvalidMatchOutcomeError("match export must contain only its telemetry table")
        canonical = sqlite3.connect(":memory:")
        canonical.executescript(migration_sql)
        actual = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'match_outcome_telemetry'"
        ).fetchone()[0]
        expected = canonical.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'match_outcome_telemetry'"
        ).fetchone()[0]
        actual_columns = tuple(
            tuple(row) for row in connection.execute("PRAGMA table_info(match_outcome_telemetry)")
        )
        expected_columns = tuple(
            tuple(row) for row in canonical.execute("PRAGMA table_info(match_outcome_telemetry)")
        )
        canonical.close()
    except sqlite3.Error as exc:
        raise InvalidMatchOutcomeError(f"invalid match outcome SQLite export: {exc}") from exc
    if _normalized_schema(actual) != _normalized_schema(expected) or actual_columns != expected_columns:
        connection.close()
        raise InvalidMatchOutcomeError("match outcome schema differs from its migration")
    return connection


def _uuid(value: Any) -> str:
    if not isinstance(value, str) or not UUID_RE.fullmatch(value):
        raise InvalidMatchOutcomeError("event and session IDs must be UUIDs")
    return str(uuid.UUID(value))


def _json_list(raw: Any, length: int) -> list[Any]:
    if not isinstance(raw, str):
        raise InvalidMatchOutcomeError("result fields must be JSON text")
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise InvalidMatchOutcomeError("result fields must be valid JSON") from exc
    if not isinstance(value, list) or len(value) != length:
        raise InvalidMatchOutcomeError("result fields must contain three items")
    return value


def load_match_outcomes(
    export_path: Path,
    migration_path: Path,
) -> tuple[list[dict[str, Any]], int]:
    connection = _read_export(export_path, migration_path)
    try:
        rows = connection.execute(
            f"SELECT {', '.join(EXPECTED_COLUMNS)} FROM match_outcome_telemetry ORDER BY id"
        ).fetchall()
    finally:
        connection.close()
    events: list[dict[str, Any]] = []
    event_ids: set[str] = set()
    session_stages: set[tuple[str, int]] = set()
    invalid_count = 0
    previous_id = 0
    for row in rows:
        try:
            row_id = row["id"]
            if not isinstance(row_id, int) or row_id <= previous_id:
                raise InvalidMatchOutcomeError("row IDs must be strictly increasing")
            previous_id = row_id
            event_id = _uuid(row["event_id"])
            session_id = _uuid(row["session_id"])
            if event_id in event_ids or (session_id, row["stage"]) in session_stages:
                raise InvalidMatchOutcomeError("duplicate event or session/stage")
            timestamp = row["client_ts"]
            if not isinstance(timestamp, str) or not ISO_RE.fullmatch(timestamp):
                raise InvalidMatchOutcomeError("invalid client timestamp")
            datetime.strptime(timestamp, "%Y-%m-%dT%H:%M:%S.%fZ")
            if row["stage"] not in STAGES or row["schema_version"] != 1:
                raise InvalidMatchOutcomeError("invalid stage or event schema")
            if not isinstance(row["model_version"], str) or not MODEL_RE.fullmatch(row["model_version"]):
                raise InvalidMatchOutcomeError("invalid model version")
            if not isinstance(row["catalog_version"], str) or not 0 < len(row["catalog_version"]) <= 128:
                raise InvalidMatchOutcomeError("invalid catalog version")
            outcomes = _json_list(row["outcomes_json"], 3)
            pairings = _json_list(row["pairings_json"], 3)
            if any(outcome not in OUTCOMES for outcome in outcomes):
                raise InvalidMatchOutcomeError("invalid team outcome")
            if any(not isinstance(slot, int) or isinstance(slot, bool) or not 0 <= slot <= 3 for slot in pairings):
                raise InvalidMatchOutcomeError("invalid opponent slot")
            known = [slot for slot in pairings if slot]
            if known and (len(known) != 3 or len(set(known)) != 3):
                raise InvalidMatchOutcomeError("known pairings must be a permutation")
            if row["adopted"] not in ADOPTED:
                raise InvalidMatchOutcomeError("invalid recommendation adoption")
        except (InvalidMatchOutcomeError, ValueError):
            invalid_count += 1
            continue
        event_ids.add(event_id)
        session_stages.add((session_id, row["stage"]))
        events.append({
            "session_id": session_id,
            "stage": row["stage"],
            "model_version": row["model_version"],
            "catalog_version": row["catalog_version"],
            "outcomes": outcomes,
            "pairings": pairings,
            "adopted": row["adopted"],
        })
    return events, invalid_count


def load_experiment_assignments(
    export_path: Path,
    migration_path: Path,
) -> tuple[list[dict[str, Any]], int]:
    try:
        export_sql = export_path.read_text(encoding="utf-8")
        migration_sql = migration_path.read_text(encoding="utf-8")
        connection = sqlite3.connect(":memory:")
        connection.row_factory = sqlite3.Row
        connection.executescript(export_sql)
        objects = connection.execute(
            "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"
        ).fetchall()
        if any(row["type"] not in {"table", "index"} for row in objects) or [
            row["name"] for row in objects if row["type"] == "table"
        ] != ["experiment_assignment_telemetry"]:
            raise InvalidMatchOutcomeError("assignment export must contain only its telemetry table")
        canonical = sqlite3.connect(":memory:")
        canonical.executescript(migration_sql)
        actual = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' "
            "AND name = 'experiment_assignment_telemetry'"
        ).fetchone()[0]
        expected = canonical.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' "
            "AND name = 'experiment_assignment_telemetry'"
        ).fetchone()[0]
        actual_columns = tuple(
            tuple(row) for row in connection.execute(
                "PRAGMA table_info(experiment_assignment_telemetry)"
            )
        )
        expected_columns = tuple(
            tuple(row) for row in canonical.execute(
                "PRAGMA table_info(experiment_assignment_telemetry)"
            )
        )
        canonical.close()
    except (OSError, sqlite3.Error) as exc:
        raise InvalidMatchOutcomeError(f"invalid experiment assignment SQL: {exc}") from exc
    if _normalized_schema(actual) != _normalized_schema(expected) or actual_columns != expected_columns:
        connection.close()
        raise InvalidMatchOutcomeError("experiment assignment schema differs from its migration")
    try:
        rows = connection.execute(
            f"SELECT {', '.join(EXPECTED_ASSIGNMENT_COLUMNS)} "
            "FROM experiment_assignment_telemetry ORDER BY id"
        ).fetchall()
    finally:
        connection.close()
    events: list[dict[str, Any]] = []
    event_ids: set[str] = set()
    session_ids: set[str] = set()
    invalid_count = 0
    previous_id = 0
    for row in rows:
        try:
            row_id = row["id"]
            if not isinstance(row_id, int) or row_id <= previous_id:
                raise InvalidMatchOutcomeError("assignment row IDs must be strictly increasing")
            previous_id = row_id
            event_id = _uuid(row["event_id"])
            session_id = _uuid(row["session_id"])
            if event_id in event_ids or session_id in session_ids:
                raise InvalidMatchOutcomeError("duplicate assignment event or session")
            timestamp = row["client_ts"]
            if not isinstance(timestamp, str) or not ISO_RE.fullmatch(timestamp):
                raise InvalidMatchOutcomeError("invalid assignment timestamp")
            datetime.strptime(timestamp, "%Y-%m-%dT%H:%M:%S.%fZ")
            if row["schema_version"] != 1 or row["experiment_id"] != EXPERIMENT_ID:
                raise InvalidMatchOutcomeError("invalid assignment schema or experiment")
            if row["experiment_group"] not in EXPERIMENT_GROUPS:
                raise InvalidMatchOutcomeError("invalid experiment group")
            if not isinstance(row["model_version"], str) or not MODEL_RE.fullmatch(row["model_version"]):
                raise InvalidMatchOutcomeError("invalid assignment model version")
            if not isinstance(row["catalog_version"], str) or not 0 < len(row["catalog_version"]) <= 128:
                raise InvalidMatchOutcomeError("invalid assignment catalog version")
        except (InvalidMatchOutcomeError, ValueError):
            invalid_count += 1
            continue
        event_ids.add(event_id)
        session_ids.add(session_id)
        events.append({
            "session_id": session_id,
            "experiment_id": row["experiment_id"],
            "experiment_group": row["experiment_group"],
            "model_version": row["model_version"],
            "catalog_version": row["catalog_version"],
        })
    return events, invalid_count


def _rate(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 6) if denominator else None


def _match_result(outcomes: Iterable[str]) -> str:
    counts = Counter(outcomes)
    if counts["win"] >= 2:
        return "win"
    if counts["loss"] >= 2:
        return "loss"
    if counts["unknown"] == 0 and counts["draw"] >= 1:
        return "draw"
    return "unknown"


def _wilson(wins: int, count: int) -> tuple[float, float]:
    z = 1.959963984540054
    p = wins / count
    denominator = 1 + z * z / count
    center = (p + z * z / (2 * count)) / denominator
    margin = z * math.sqrt(p * (1 - p) / count + z * z / (4 * count * count)) / denominator
    return center - margin, center + margin


def _comparison(adopted: list[int], unadopted: list[int]) -> dict[str, Any] | None:
    if len(adopted) < MIN_COMPARISON_SUPPORT or len(unadopted) < MIN_COMPARISON_SUPPORT:
        return None
    adopted_wins = sum(adopted)
    unadopted_wins = sum(unadopted)
    adopted_rate = adopted_wins / len(adopted)
    unadopted_rate = unadopted_wins / len(unadopted)
    adopted_low, adopted_high = _wilson(adopted_wins, len(adopted))
    unadopted_low, unadopted_high = _wilson(unadopted_wins, len(unadopted))
    low = adopted_rate - unadopted_rate - math.sqrt(
        (adopted_rate - adopted_low) ** 2 + (unadopted_high - unadopted_rate) ** 2
    )
    high = adopted_rate - unadopted_rate + math.sqrt(
        (adopted_high - adopted_rate) ** 2 + (unadopted_rate - unadopted_low) ** 2
    )
    return {
        "method": "newcombe_wilson_95",
        "adopted_sample_count": len(adopted),
        "unadopted_sample_count": len(unadopted),
        "adopted_win_rate": round(adopted_rate, 6),
        "unadopted_win_rate": round(unadopted_rate, 6),
        "difference": round(adopted_rate - unadopted_rate, 6),
        "ci95_low": round(low, 6),
        "ci95_high": round(high, 6),
    }


def _experiment_comparison(
    legacy_results: list[int],
    optimized_results: list[int],
) -> dict[str, Any] | None:
    comparison = _comparison(optimized_results, legacy_results)
    if comparison is None:
        return None
    return {
        "method": comparison["method"],
        "legacy_sample_count": comparison["unadopted_sample_count"],
        "optimized_sample_count": comparison["adopted_sample_count"],
        "legacy_win_rate": comparison["unadopted_win_rate"],
        "optimized_win_rate": comparison["adopted_win_rate"],
        "difference": comparison["difference"],
        "ci95_low": comparison["ci95_low"],
        "ci95_high": comparison["ci95_high"],
    }


def _experiment_rows(
    rounds: list[Mapping[str, Any]],
    matches: list[Mapping[str, Any]],
    assignments: list[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    by_session = {str(event["session_id"]): event for event in assignments}
    keys = sorted({
        (str(event["experiment_id"]), str(event["model_version"]), str(event["catalog_version"]))
        for event in assignments
    })
    eligible: dict[tuple[str, str, str, int, str], set[str]] = defaultdict(set)
    submissions: dict[tuple[str, str, str, int, str], list[Mapping[str, Any]]] = defaultdict(list)
    for event in rounds:
        assignment = by_session.get(str(event["session_id"]))
        if assignment is None or event["round_number"] not in STAGES:
            continue
        if (
            event["model_version"] != assignment["model_version"]
            or event["catalog_version"] != assignment["catalog_version"]
        ):
            continue
        key = (
            str(assignment["experiment_id"]),
            str(assignment["model_version"]),
            str(assignment["catalog_version"]),
            int(event["round_number"]),
            str(assignment["experiment_group"]),
        )
        eligible[key].add(str(event["session_id"]))
    for event in matches:
        assignment = by_session.get(str(event["session_id"]))
        if assignment is None:
            continue
        if (
            event["model_version"] != assignment["model_version"]
            or event["catalog_version"] != assignment["catalog_version"]
        ):
            continue
        key = (
            str(assignment["experiment_id"]),
            str(assignment["model_version"]),
            str(assignment["catalog_version"]),
            int(event["stage"]),
            str(assignment["experiment_group"]),
        )
        submissions[key].append(event)
    rows = []
    for experiment_id, model_version, catalog_version in keys:
        for stage in STAGES:
            group_rows = []
            binary_results: dict[str, list[int]] = {}
            for group in EXPERIMENT_GROUPS:
                key = (experiment_id, model_version, catalog_version, stage, group)
                assigned = {
                    str(event["session_id"])
                    for event in assignments
                    if event["experiment_id"] == experiment_id
                    and event["model_version"] == model_version
                    and event["catalog_version"] == catalog_version
                    and event["experiment_group"] == group
                }
                eligible_sessions = eligible[key]
                submitted_sessions = {str(event["session_id"]) for event in submissions[key]}
                results = [_match_result(event["outcomes"]) for event in submissions[key]]
                result_counts = Counter(results)
                known_matches = len(results) - result_counts["unknown"]
                binary_results[group] = [int(result == "win") for result in results if result != "unknown"]
                interval = (
                    [round(value, 6) for value in _wilson(result_counts["win"], known_matches)]
                    if known_matches
                    else None
                )
                group_rows.append({
                    "experiment_group": group,
                    "assignment_count": len(assigned),
                    "eligible_session_count": len(eligible_sessions),
                    "submission_count": len(submissions[key]),
                    "eligible_submission_count": len(eligible_sessions & submitted_sessions),
                    "backfill_rate": _rate(
                        len(eligible_sessions & submitted_sessions), len(eligible_sessions)
                    ),
                    "known_match_count": known_matches,
                    "match_win_count": result_counts["win"],
                    "match_loss_count": result_counts["loss"],
                    "match_draw_count": result_counts["draw"],
                    "match_win_rate": _rate(result_counts["win"], known_matches),
                    "match_win_ci95": interval,
                    "qualification_rate": (
                        _rate(result_counts["win"], known_matches) if stage in (6, 8) else None
                    ),
                })
            rows.append({
                "experiment_id": experiment_id,
                "model_version": model_version,
                "catalog_version": catalog_version,
                "stage": stage,
                "groups": group_rows,
                "comparison": _experiment_comparison(
                    binary_results["legacy"], binary_results["optimized"]
                ),
            })
    return rows


def build_match_outcome_artifact(
    round_events: Iterable[Mapping[str, Any]],
    match_events: Iterable[Mapping[str, Any]],
    invalid_event_count: int = 0,
    assignment_events: Iterable[Mapping[str, Any]] = (),
    invalid_assignment_count: int = 0,
) -> dict[str, Any]:
    rounds = list(round_events)
    matches = list(match_events)
    assignments = list(assignment_events)
    eligible: dict[tuple[str, str, int], set[str]] = defaultdict(set)
    for event in rounds:
        if event["round_number"] in STAGES:
            key = (str(event["model_version"]), str(event["catalog_version"]), int(event["round_number"]))
            eligible[key].add(str(event["session_id"]))
    grouped: dict[tuple[str, str, int], list[Mapping[str, Any]]] = defaultdict(list)
    for event in matches:
        key = (str(event["model_version"]), str(event["catalog_version"]), int(event["stage"]))
        grouped[key].append(event)
    rows = []
    for key in sorted(set(eligible) | set(grouped)):
        model_version, catalog_version, stage = key
        submissions = grouped[key]
        eligible_sessions = eligible[key]
        submitted_sessions = {str(event["session_id"]) for event in submissions}
        results = [_match_result(event["outcomes"]) for event in submissions]
        result_counts = Counter(results)
        team_counts = Counter(
            outcome for event in submissions for outcome in event["outcomes"] if outcome != "unknown"
        )
        adopted_counts = Counter(event["adopted"] for event in submissions)
        known_adoptions = adopted_counts["yes"] + adopted_counts["no"]
        adopted_results = [
            int(result == "win")
            for event, result in zip(submissions, results, strict=True)
            if event["adopted"] == "yes" and result != "unknown"
        ]
        unadopted_results = [
            int(result == "win")
            for event, result in zip(submissions, results, strict=True)
            if event["adopted"] == "no" and result != "unknown"
        ]
        known_matches = len(submissions) - result_counts["unknown"]
        known_teams = sum(team_counts.values())
        rows.append({
            "model_version": model_version,
            "catalog_version": catalog_version,
            "stage": stage,
            "eligible_session_count": len(eligible_sessions),
            "submission_count": len(submissions),
            "eligible_submission_count": len(eligible_sessions & submitted_sessions),
            "backfill_rate": _rate(len(eligible_sessions & submitted_sessions), len(eligible_sessions)),
            "known_match_count": known_matches,
            "match_win_count": result_counts["win"],
            "match_loss_count": result_counts["loss"],
            "match_draw_count": result_counts["draw"],
            "match_win_rate": _rate(result_counts["win"], known_matches),
            "match_score_rate": _rate(result_counts["win"] * 2 + result_counts["draw"], known_matches * 2),
            "known_team_count": known_teams,
            "team_win_rate": _rate(team_counts["win"], known_teams),
            "team_loss_rate": _rate(team_counts["loss"], known_teams),
            "team_draw_rate": _rate(team_counts["draw"], known_teams),
            "known_adoption_count": known_adoptions,
            "adoption_rate": _rate(adopted_counts["yes"], known_adoptions),
            "comparison": _comparison(adopted_results, unadopted_results),
        })
    return {
        "schema": {"version": SCHEMA_VERSION, "source_event_schema_version": 1},
        "summary": {
            "eligible_session_count": len({
                (event["model_version"], event["catalog_version"], event["round_number"], event["session_id"])
                for event in rounds if event["round_number"] in STAGES
            }),
            "submission_count": len(matches),
            "invalid_event_count": invalid_event_count,
            "known_match_count": sum(row["known_match_count"] for row in rows),
        },
        "minimum_comparison_support": MIN_COMPARISON_SUPPORT,
        "rows": rows,
        "experiments": {
            "minimum_comparison_support": MIN_COMPARISON_SUPPORT,
            "assignment_count": len(assignments),
            "invalid_event_count": invalid_assignment_count,
            "rows": _experiment_rows(rounds, matches, assignments),
        },
    }
