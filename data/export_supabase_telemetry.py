from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

PAGE_SIZE = 1_000
ROOT = Path(__file__).resolve().parent.parent
TABLES = {
    "round_telemetry": {
        "migration": "0001_round_telemetry.sql",
        "columns": (
            "event_id",
            "session_id",
            "client_ts",
            "received_at",
            "round_number",
            "round_type",
            "schema_version",
            "model_version",
            "catalog_version",
            "pool_before_json",
            "offered_sets_json",
            "paired_scores_json",
            "recommended_index",
            "chosen_index",
            "preference_model_version",
            "preference_probs_json",
        ),
    },
    "match_outcome_telemetry": {
        "migration": "0005_match_outcome_telemetry.sql",
        "columns": (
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
        ),
    },
    "experiment_assignment_telemetry": {
        "migration": "0006_experiment_assignment_telemetry.sql",
        "columns": (
            "event_id",
            "session_id",
            "client_ts",
            "received_at",
            "schema_version",
            "experiment_id",
            "experiment_group",
            "model_version",
            "catalog_version",
        ),
    },
}


class SupabaseExportError(RuntimeError):
    pass


def _read_page(base_url: str, key: str, table: str, columns: tuple[str, ...], offset: int) -> list[dict[str, Any]]:
    query = urlencode({
        "select": ",".join(("id", *columns)),
        "order": "id.asc",
    })
    request = Request(
        f"{base_url}/rest/v1/{table}?{query}",
        headers={
            "Accept": "application/json",
            "apikey": key,
            **({"Authorization": f"Bearer {key}"} if key.startswith("eyJ") else {}),
            "Range-Unit": "items",
            "Range": f"{offset}-{offset + PAGE_SIZE - 1}",
        },
    )
    try:
        with urlopen(request, timeout=60) as response:
            payload = json.load(response)
    except HTTPError as exc:
        raise SupabaseExportError(f"{table} export returned HTTP {exc.code}") from exc
    except (URLError, TimeoutError) as exc:
        raise SupabaseExportError(f"{table} export connection failed") from exc
    except json.JSONDecodeError as exc:
        raise SupabaseExportError(f"{table} export returned invalid JSON") from exc
    if not isinstance(payload, list) or any(not isinstance(row, dict) for row in payload):
        raise SupabaseExportError(f"{table} export must be a JSON array of rows")
    expected = {"id", *columns}
    if any(set(row) != expected for row in payload):
        raise SupabaseExportError(f"{table} export columns differ from the export contract")
    return payload


def _read_table(base_url: str, key: str, table: str, columns: tuple[str, ...]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    previous_id = 0
    while True:
        page = _read_page(base_url, key, table, columns, len(rows))
        for row in page:
            row_id = row["id"]
            if not isinstance(row_id, int) or isinstance(row_id, bool) or row_id <= previous_id:
                raise SupabaseExportError(f"{table} row IDs must be strictly increasing")
            previous_id = row_id
            rows.append(row)
        if len(page) < PAGE_SIZE:
            return rows


def _sql_value(value: Any) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, str):
        return "'" + value.replace("'", "''") + "'"
    raise SupabaseExportError("telemetry exports support only strings, integers and nulls")


def _export_sql(table: str, columns: tuple[str, ...], rows: list[dict[str, Any]]) -> str:
    migration = ROOT / "web/migrations" / str(TABLES[table]["migration"])
    statements = [migration.read_text(encoding="utf-8").strip()]
    names = ", ".join(f'"{column}"' for column in ("id", *columns))
    for row in rows:
        values = ", ".join(_sql_value(row[column]) for column in ("id", *columns))
        statements.append(f'INSERT INTO "{table}" ({names}) VALUES ({values});')
    return "\n".join(statements) + "\n"


def export_supabase(base_url: str, key: str, output_dir: Path) -> dict[str, int]:
    if not base_url or not key:
        raise SupabaseExportError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")
    base_url = base_url.rstrip("/")
    exports = {
        table: _read_table(base_url, key, table, specification["columns"])
        for table, specification in TABLES.items()
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    counts = {}
    for table, rows in exports.items():
        columns = TABLES[table]["columns"]
        path = output_dir / f"{table}.sql"
        path.write_text(_export_sql(table, columns, rows), encoding="utf-8")
        os.chmod(path, 0o600)
        counts[table] = len(rows)
    return counts


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, required=True)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        counts = export_supabase(
            os.environ.get("SUPABASE_URL", ""),
            os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""),
            args.output_dir,
        )
    except (OSError, SupabaseExportError) as exc:
        print(f"Supabase telemetry export failed: {exc}", file=sys.stderr)
        return 1
    for table, count in counts.items():
        print(f"Exported {table}: {count} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
