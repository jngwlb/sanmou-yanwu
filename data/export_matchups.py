#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

from export_common_teams import FILE_DATE, build_of

ROOT = Path(__file__).resolve().parent.parent
MATCHUP_COUNT = 24


def read_games(folder: Path) -> list[tuple[str, list[dict]]]:
    grouped: dict[tuple[str, str], dict[int, dict]] = {}
    dates: dict[tuple[str, str], str] = {}
    for path in sorted(folder.glob("*.json")):
        dated = FILE_DATE.match(path.name)
        if not dated:
            continue
        battle = json.loads(path.read_text(encoding="utf-8"))
        match = battle.get("match")
        if not isinstance(match, dict):
            continue
        series_id = match.get("seriesId")
        game_id = match.get("gameId")
        team = match.get("team")
        if not series_id or not game_id or team not in (1, 2, 3):
            continue
        if any(not isinstance(battle.get(side), list) or len(battle[side]) != 3 for side in ("1", "2")):
            continue
        key = (str(series_id), str(game_id))
        grouped.setdefault(key, {})[team] = battle
        dates[key] = max(dates.get(key, ""), dated.group(1))
    return [(dates[key], [teams[team] for team in (1, 2, 3)]) for key, teams in grouped.items() if len(teams) == 3]


def matchup(battles: list[dict]) -> dict:
    return {"sides": [[build_of(battle, side) for battle in battles] for side in ("1", "2")]}


def export_matchups(games: list[tuple[str, list[dict]]], limit: int = MATCHUP_COUNT) -> dict:
    if not games:
        raise ValueError("no complete three-team games found")
    grouped: dict[str, int] = defaultdict(int)
    examples: dict[str, dict] = {}
    for _, battles in games:
        value = matchup(battles)
        key = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        grouped[key] += 1
        examples[key] = value
    ranked = sorted(grouped, key=lambda key: (-grouped[key], key))
    selected = ranked[:limit]
    observations = sum(grouped.values())
    return {
        "date": max(day for day, _ in games),
        "completeMatches": observations,
        "observations": observations,
        "combinations": len(ranked),
        "coveredObservations": sum(grouped[key] for key in selected),
        "matchups": [{"weight": grouped[key], **examples[key]} for key in selected],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--battles", type=Path, default=ROOT / "data/battles")
    parser.add_argument("--output", type=Path, default=ROOT / "web/public/game-data/matchups.json")
    parser.add_argument("--limit", type=int, default=MATCHUP_COUNT)
    args = parser.parse_args(argv)
    try:
        if args.limit < 1:
            raise ValueError("limit must be positive")
        result = export_matchups(read_games(args.battles), args.limit)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    except (OSError, KeyError, TypeError, ValueError) as error:
        print(f"matchup export failed: {error}", file=sys.stderr)
        return 1
    print(
        f"{len(result['matchups'])} combinations covering {result['coveredObservations']} / "
        f"{result['observations']} complete games written to {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
