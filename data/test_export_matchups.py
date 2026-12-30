from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

COMMAND = Path(__file__).resolve().parent / "export_matchups.py"


def hero(name: str, innate: str, first: str, second: str) -> dict:
    return {
        "name": name,
        "skills": [innate, first, second],
        "red": 2,
        "skillRed": [3, 4, 5],
        "support": False,
        "supportSkills": [],
    }


def battle(game_id: str, team: int, variant: bool = False) -> dict:
    names = [("祝融", "南疆烈刃"), ("孟获", "雄护南疆"), ("袁绍", "四世三公")]
    side = [hero(name, innate, "威名显赫", "锐不可当") for name, innate in names]
    return {
        "1": side,
        "2": side,
        "winner": "1",
        "formations": {"1": {"name": "箕形阵" if variant else "雁形阵"}, "2": {"name": "箕形阵"}},
        "match": {
            "seriesId": "秘密系列赛",
            "gameId": game_id,
            "team": team,
            "region": "秘密赛区",
            "players": {
                "1": {"id": "秘密玩家甲", "name": "玩家甲", "union": "秘密联盟甲"},
                "2": {"id": "秘密玩家乙", "name": "玩家乙", "union": "秘密联盟乙"},
            },
        },
    }


def run(tmp_path: Path, files: dict[str, dict], limit: int = 24) -> tuple[subprocess.CompletedProcess, dict | None]:
    battles = tmp_path / "battles"
    battles.mkdir()
    for name, content in files.items():
        (battles / name).write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
    output = tmp_path / "matchups.json"
    done = subprocess.run(
        [sys.executable, str(COMMAND), "--battles", str(battles), "--output", str(output), "--limit", str(limit)],
        capture_output=True,
        text=True,
    )
    return done, json.loads(output.read_text(encoding="utf-8")) if output.exists() else None


def complete_files() -> dict[str, dict]:
    files = {}
    for index, (game_id, variant) in enumerate((("g1", False), ("g2", False), ("g3", True))):
        for team in (1, 2, 3):
            files[f"2026-12-{19 - index:02d}-10000{team}_cache_{game_id}_{team}.json"] = battle(game_id, team, variant)
    for team in (1, 2):
        files[f"2026-12-16-10000{team}_cache_g4_{team}.json"] = battle("g4", team)
    return files


def test_full_games_are_grouped_anonymously_and_weighted_by_real_observations(tmp_path: Path):
    done, result = run(tmp_path, complete_files(), limit=1)

    assert done.returncode == 0, done.stderr
    assert result["date"] == "2026-12-19"
    assert result["completeMatches"] == 3
    assert result["observations"] == 3
    assert result["combinations"] == 2
    assert result["coveredObservations"] == 2
    assert len(result["matchups"]) == 1
    assert result["matchups"][0]["weight"] == 2
    assert len(result["matchups"][0]["sides"]) == 2
    assert all(len(side) == 3 for side in result["matchups"][0]["sides"])
    placed = result["matchups"][0]["sides"][0][0]["heroes"][0]
    assert placed["skillRed"] == [4, 5]
    assert placed["grade"] == 3
    text = json.dumps(result, ensure_ascii=False)
    for secret in ("秘密", "玩家", "g1", "g2", "g3", "g4"):
        assert secret not in text


def test_incomplete_games_fail_without_writing(tmp_path: Path):
    files = {f"2026-12-19-10000{team}_cache_g4_{team}.json": battle("g4", team) for team in (1, 2)}
    done, result = run(tmp_path, files)

    assert done.returncode == 1
    assert "no complete three-team games" in done.stderr
    assert result is None
