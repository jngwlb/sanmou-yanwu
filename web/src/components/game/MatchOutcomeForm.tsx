import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import { LINEUP_MODEL_VERSION } from '../../data';
import { recordMatchOutcomeTelemetry } from '../../services/matchTelemetry';
import type {
  MatchOutcomeStage,
  RecommendationAdoption,
  TeamOutcome,
} from '../../types/telemetry';

const OUTCOME_OPTIONS: { value: TeamOutcome; label: string }[] = [
  { value: 'unknown', label: '未知' },
  { value: 'win', label: '胜' },
  { value: 'loss', label: '负' },
  { value: 'draw', label: '平' },
];

const MatchOutcomeForm = ({ stage }: { stage: MatchOutcomeStage }) => {
  const [outcomes, setOutcomes] = useState<[TeamOutcome, TeamOutcome, TeamOutcome]>([
    'unknown',
    'unknown',
    'unknown',
  ]);
  const [pairings, setPairings] = useState<[number, number, number]>([0, 0, 0]);
  const [adopted, setAdopted] = useState<RecommendationAdoption>('unknown');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const submit = () => {
    const known = pairings.filter(Boolean);
    if (known.length !== 0 && (known.length !== 3 || new Set(known).size !== 3)) {
      setError('三队对位请全部填为不同的对手槽位，或全部保留未知。');
      return;
    }
    const accepted = recordMatchOutcomeTelemetry({
      stage,
      modelVersion: LINEUP_MODEL_VERSION,
      outcomes,
      pairings,
      adopted,
    });
    setError(accepted ? '' : '当前浏览器无法保存回填，请稍后再试。');
    setSubmitted(accepted);
  };

  return (
    <Box component="section" aria-label={`第 ${stage} 阶段赛果回填`} sx={{ mt: 1.5, pt: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography variant="subtitle2" gutterBottom>自愿回填第 {stage} 阶段赛果</Typography>
      <Typography variant="caption" component="p" color="text.secondary">
        只在你主动提交时记录，全部保留未知也可以。用于按版本统计真实结果，不会自动读取游戏赛果。
      </Typography>
      <Grid container spacing={1} sx={{ mt: 0.25 }}>
        {[0, 1, 2].map((index) => (
          <Grid size={{ xs: 12, sm: 4 }} key={index}>
            <FormControl fullWidth size="small">
              <InputLabel id={`team-outcome-${stage}-${index}`}>第 {index + 1} 队结果</InputLabel>
              <Select
                labelId={`team-outcome-${stage}-${index}`}
                label={`第 ${index + 1} 队结果`}
                value={outcomes[index]}
                onChange={(event) => setOutcomes((current) => {
                  const next = [...current] as typeof current;
                  next[index] = event.target.value as TeamOutcome;
                  return next;
                })}
              >
                {OUTCOME_OPTIONS.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl fullWidth size="small" sx={{ mt: 1 }}>
              <InputLabel id={`team-pairing-${stage}-${index}`}>第 {index + 1} 队对手槽位</InputLabel>
              <Select
                labelId={`team-pairing-${stage}-${index}`}
                label={`第 ${index + 1} 队对手槽位`}
                value={pairings[index]}
                onChange={(event) => setPairings((current) => {
                  const next = [...current] as typeof current;
                  next[index] = Number(event.target.value);
                  return next;
                })}
              >
                <MenuItem value={0}>未知</MenuItem>
                <MenuItem value={1}>对手第 1 队</MenuItem>
                <MenuItem value={2}>对手第 2 队</MenuItem>
                <MenuItem value={3}>对手第 3 队</MenuItem>
              </Select>
            </FormControl>
          </Grid>
        ))}
      </Grid>
      <FormControl fullWidth size="small" sx={{ mt: 1 }}>
        <InputLabel id={`adopted-${stage}`}>是否按推荐上阵</InputLabel>
        <Select
          labelId={`adopted-${stage}`}
          label="是否按推荐上阵"
          value={adopted}
          onChange={(event) => setAdopted(event.target.value as RecommendationAdoption)}
        >
          <MenuItem value="unknown">未知</MenuItem>
          <MenuItem value="yes">是</MenuItem>
          <MenuItem value="no">否</MenuItem>
        </Select>
      </FormControl>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      {submitted && <Alert severity="success" sx={{ mt: 1 }}>已提交；同一阶段重复提交不会重复计数。</Alert>}
      <Button variant="outlined" fullWidth sx={{ mt: 1 }} onClick={submit} disabled={submitted}>
        提交第 {stage} 阶段赛果
      </Button>
    </Box>
  );
};

export default MatchOutcomeForm;
