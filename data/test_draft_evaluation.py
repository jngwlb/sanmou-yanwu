from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMMAND = ROOT / "web/scripts/evaluate-draft.mjs"
NODE = shutil.which("node.cmd") or shutil.which("node") or "node"


def run_evaluation() -> dict:
    done = subprocess.run(
        [
            NODE,
            str(COMMAND),
            "--games",
            "1",
            "--scenarios",
            "1",
            "--seed",
            "20261230",
        ],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    return json.loads(done.stdout)


def test_real_ten_round_evaluation_is_deterministic_and_grouped_by_game():
    first = run_evaluation()
    second = run_evaluation()

    assert first == second
    assert first["metric"] == "internal_lineup_score"
    assert first["real_match_outcomes"] is False
    assert first["grouping"] == "whole_ten_round_game"
    assert first["whole_game_count"] == 1
    assert first["scenario_count_per_early_option"] == 1
    assert first["random_scenarios_shared_across_options"] is True
    assert [row["stage"] for row in first["stages"]] == [6, 8, 10]
    assert len(first["games"]) == 1
    game = first["games"][0]
    for policy in ("current", "future"):
        assert list(game[policy]["stages"]) == ["6", "8", "10"]
        assert all(isinstance(score, (int, float)) for score in game[policy]["stages"].values())
    assert game["final_score_difference"] == game["future"]["stages"]["10"] - game["current"]["stages"]["10"]
