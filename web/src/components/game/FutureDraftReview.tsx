import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import { createFutureDraftScenarios, futureRounds } from '../../services/futureDraft';
import { runLineup } from '../../services/lineupClient';
import { stratagemSupportSkills } from '../../services/gameLogic';
import type { FutureDraftResult } from '../../services/lineupProtocol';
import type { GameState, OptionAnalysis, RoundType } from '../../types/game';

interface FutureDraftReviewProps {
  gameState: GameState;
  options: string[][];
  analysis: OptionAnalysis[];
  roundType: RoundType;
  availableHeroes: string[];
  availableSkills: string[];
}

const FutureDraftReview = ({
  gameState,
  options,
  analysis,
  roundType,
  availableHeroes,
  availableSkills,
}: FutureDraftReviewProps) => {
  const [result, setResult] = useState<FutureDraftResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const request = useRef(0);
  const roundNumber = gameState.round_number;
  const offerKey = JSON.stringify(options);
  const scoreKey = JSON.stringify(analysis.map((option) => [option.set_index, option.score]));
  const enabled = roundNumber <= 6 && analysis.length === 3 && futureRounds(roundNumber).length > 0;
  useEffect(() => {
    request.current += 1;
    setResult(null);
    setProgress(null);
    setError('');
    return () => {
      request.current += 1;
    };
  }, [offerKey, scoreKey]);
  if (!enabled) return null;

  const run = () => {
    const id = ++request.current;
    const heroes = [
      ...gameState.current_heroes,
      ...(gameState.support_hero ? [gameState.support_hero] : []),
    ];
    const skills = [
      ...gameState.current_skills,
      ...gameState.support_skills,
      ...stratagemSupportSkills(gameState),
    ];
    const scenarios = createFutureDraftScenarios({
      roundNumber,
      heroes,
      skills,
      options,
      availableHeroes,
      availableSkills,
    });
    if (!scenarios.length) {
      setError('卡库不足，无法生成后续发牌情景。');
      return;
    }
    setProgress(0);
    setResult(null);
    setError('');
    runLineup('future', {
      heroes,
      skills,
      options,
      kind: roundType,
      currentScores: [0, 1, 2].map((index) =>
        analysis.find((option) => option.set_index === index)?.score ?? 0
      ),
      scenarios,
      rounds: futureRounds(roundNumber),
    }, (value) => {
      if (id === request.current) setProgress(value);
    }).then((found) => {
      if (id !== request.current) return;
      setResult(found);
      setProgress(1);
    }, (failure: Error) => {
      if (id !== request.current) return;
      setProgress(null);
      setError(failure.message);
    });
  };

  return (
    <Box component="section" aria-label="后续补强参考" sx={{ mt: 1.5 }}>
      <Typography variant="subtitle2">后续补强参考</Typography>
      <Typography variant="caption" component="p" color="text.secondary">
        8 个共用随机情景，假设后续两轮直接获得情景卡包；不代表真实发牌概率，不改变当前推荐。
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {progress !== null && !result && (
        <Box role="status">
          <Typography variant="caption">正在复评共用情景… {Math.round(progress * 100)}%</Typography>
          <LinearProgress variant="determinate" value={progress * 100} />
        </Box>
      )}
      {result && (
        <Box component="ul" aria-label="后续补强结果" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {result.options.map((option) => (
            <Box component="li" key={option.set_index} data-testid="future-draft-option">
              <Typography variant="body2">
                第 {option.set_index + 1} 组：未来内部均分 {option.futureMean.toFixed(2)}，相对当前 {option.delta >= 0 ? '+' : ''}{option.delta.toFixed(2)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
      {!result && (
        <Button variant="outlined" size="small" onClick={run} disabled={progress !== null}>
          评估后续补强
        </Button>
      )}
    </Box>
  );
};

export default FutureDraftReview;
