import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import matchups from 'virtual:matchups';
import { runSimulator } from '../../services/simulatorClient';
import { realMatchOpponents } from '../../services/matchSimulation';
import type { RankedCards } from '../../services/lineupSearch';
import type { MatchResult, SimTeam } from '../../services/simulatorProtocol';

const percent = (value: number) => `${Math.round(value * 100)}%`;

interface SupportMatchReviewProps {
  candidates: RankedCards[];
  teams: SimTeam[][];
  onAdopt: (cards: string[]) => void;
}

const SupportMatchReview = ({ candidates, teams, onAdopt }: SupportMatchReviewProps) => {
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  useEffect(() => () => {
    request.current++;
  }, []);
  if (!candidates.length || candidates.length !== teams.length) return null;

  const run = () => {
    const id = ++request.current;
    setProgress(0);
    setResult(null);
    setError(null);
    runSimulator('match', { candidates: teams, opponents: realMatchOpponents() }, (done, total) => {
      if (id === request.current) setProgress(done / Math.max(1, total));
    }).then((found) => {
      if (id !== request.current) return;
      setProgress(1);
      setResult(found);
    }, (failure: Error) => {
      if (id !== request.current) return;
      setProgress(null);
      setError(failure.message);
    });
  };

  const ranked = result?.candidates.slice().sort((a, b) => b.probability - a.probability || a.index - b.index) ?? [];
  const best = ranked.length ? candidates[ranked[0].index] : null;
  return (
    <Box aria-label="整场复评" sx={{ mt: 1.5, pt: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography variant="subtitle2" gutterBottom>整场至少赢两队</Typography>
      <Typography variant="caption" component="p" color="text.secondary">
        比较原融合组合与前 3 个排阵组合。使用 {matchups.matchups.length} 组真实三队对手，覆盖 {matchups.coveredObservations} / {matchups.observations} 次完整比赛观察，样本日期 {matchups.date}。
      </Typography>
      <Typography variant="caption" component="p" color="text.secondary">
        条件独立近似，平局按半胜；每个对位固定种子并攻守互换。整场概率与单队模拟胜率是不同指标。
      </Typography>
      {error && <Alert severity="error" sx={{ mt: 1 }}>整场复评失败：{error}</Alert>}
      {progress !== null && !result && (
        <Box role="status" sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">正在复评完整三队… {Math.round(progress * 100)}%</Typography>
          <LinearProgress variant="determinate" value={progress * 100} />
        </Box>
      )}
      {result && (
        <>
          {result.notes.none.length > 0 && <Alert severity="warning" sx={{ mt: 1 }}>未完整建模，模拟中不生效：{result.notes.none.join('、')}</Alert>}
          {result.notes.generic.length > 0 && <Alert severity="info" sx={{ mt: 1 }}>仅按战法文字近似：{result.notes.generic.join('、')}</Alert>}
          <Box component="ul" aria-label="整场候选结果" sx={{ m: 0, mt: 1, p: 0, listStyle: 'none' }}>
            {ranked.map((row) => (
              <Box component="li" key={row.index} data-testid="match-candidate-result" sx={{ py: 0.75, borderTop: '1px dashed', borderColor: 'divider' }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{candidates[row.index].cards.join(' + ')}</Typography>
                <Typography variant="body2">至少赢两队：{percent(row.probability)}</Typography>
                <Typography variant="caption" color="text.secondary">
                  三队模拟得分率：{row.pairRates.map(percent).join(' / ')}
                </Typography>
              </Box>
            ))}
          </Box>
          {best && (
            <Button variant="contained" color="secondary" fullWidth sx={{ mt: 1 }} onClick={() => onAdopt(best.cards)}>
              将整场首选设为支援战法
            </Button>
          )}
        </>
      )}
      {!result && (
        <Button variant="outlined" fullWidth sx={{ mt: 1 }} onClick={run} disabled={progress !== null}>
          复评整场至少赢两队
        </Button>
      )}
    </Box>
  );
};

export default SupportMatchReview;
