from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _report(game: int, team: int, game_id: str | int, **times: str) -> dict:
    sides = {}
    for side in (1, 2):
        sides[str(side)] = [
            {
                "name": f"h-{game}-{team}-{side}-{slot}",
                "skills": [
                    f"default-{game}-{team}-{side}-{slot}",
                    f"skill-a-{game}-{team}-{side}-{slot}",
                    f"skill-b-{game}-{team}-{side}-{slot}",
                ],
            }
            for slot in range(3)
        ]
    return {
        "match": {
            "seriesId": f"series-{game}",
            "gameId": game_id,
            "team": team,
            "players": {"1": {"id": "player-a"}, "2": {"id": "player-b"}},
        },
        "winner": "1",
        "1": sides["1"],
        "2": sides["2"],
        **times,
    }


class LineupTimeSplitCliTests(unittest.TestCase):
    def test_audit_excludes_unknown_dates_and_reads_captured_at(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            battles = directory / "battles"
            uploads = directory / "uploads"
            battles.mkdir()
            uploads.mkdir()
            cutoff = datetime.fromisoformat("2026-01-01").timestamp()
            specifications = [
                (0, int(cutoff - 100), {"captured_at": "2026-01-02T00:00:00Z"}),
                (1, int(cutoff + 100), {"uploaded_at": "2025-01-01T00:00:00Z"}),
                (2, "unknown-captured", {"captured_at": "2025-12-31T00:00:00Z"}),
                (3, "unknown-missing", {"uploaded_at": "not-a-time"}),
            ]
            for game, game_id, times in specifications:
                for team in (1, 2, 3):
                    report = _report(game, team, game_id, **times)
                    (battles / f"{game}-{team}.json").write_text(
                        json.dumps(report),
                        encoding="utf-8",
                    )

            completed = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "data.lineup_net",
                    "--audit-time-split",
                    "--split",
                    "time:2026-01-01",
                    "--battles",
                    str(battles),
                    "--uploads",
                    str(uploads),
                ],
                cwd=ROOT,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            result = json.loads(completed.stdout.strip().splitlines()[-1])
            self.assertEqual(result["complete_games"], 4)
            self.assertEqual(result["train_games"], 1)
            self.assertEqual(result["validation_games"], 1)
            self.assertEqual(result["unknown_time_games"], 2)
            self.assertEqual(result["fit_battles"], 6)
            self.assertEqual(result["val_battles"], 3)
            self.assertEqual(result["unknown_time_battles"], 3)


if __name__ == "__main__":
    unittest.main()
