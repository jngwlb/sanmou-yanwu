import { Typography, Box, ButtonBase, Alert, LinearProgress } from '@mui/material';
import type { SupportRequest } from '../../hooks/useSupportRequest';
import type { LineupView, RankedCards } from '../../services/lineupSearch';

const signed = (value: number): string => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;

export const SupportProgress = ({ request, label }: { request: SupportRequest; label: string }) =>
  request.error ? (
    <Alert severity="error">推荐失败：{request.error}</Alert>
  ) : (
    <Box role="status" sx={{ py: 1 }}>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        正在逐个比较{label}… {Math.round(request.progress * 100)}%
      </Typography>
      <LinearProgress variant="determinate" value={request.progress * 100} />
    </Box>
  );

interface SupportCandidateRowProps {
  name: string;
  gain: number;
  selected: boolean;
  onClick: () => void;
}

const strength = (value: number | null): string => value === null ? '—' : value.toFixed(3);

export const SupportPairDetails = ({ candidate, baseLineup }: { candidate: RankedCards; baseLineup: LineupView }) => {
  const locations = candidate.cards.map((card) => {
    for (let team = 0; team < candidate.lineup.teams.length; team++) {
      const slot = candidate.lineup.teams[team].skills.indexOf(card);
      if (slot >= 0) return { card, team, carrier: candidate.lineup.teams[team].heroes[slot >> 1] };
    }
    return { card, team: -1, carrier: '' };
  });
  const before = new Set(baseLineup.teams.flatMap((team) => team.skills).filter(Boolean));
  const after = new Set(candidate.lineup.teams.flatMap((team) => team.skills).filter(Boolean));
  const removed = [...before].filter((skill) => !after.has(skill));
  return (
    <Box aria-label="组合排阵详情" sx={{ mt: 1.5, p: 1, border: '1px solid', borderColor: 'divider', borderRadius: '8px' }}>
      <Typography variant="subtitle2" gutterBottom>所选组合的完整排阵</Typography>
      {locations.map(({ card, team, carrier }) => (
        <Typography key={card} variant="body2" data-testid="support-card-location">
          {card}：{team < 0 ? '未上阵' : `队伍${['一', '二', '三'][team]} · ${carrier || '未上阵'}`}
        </Typography>
      ))}
      <Typography variant="body2" sx={{ mt: 0.75 }}>
        换下战法：{removed.length ? removed.join('、') : '无'}
      </Typography>
      <Typography variant="subtitle2" sx={{ mt: 1 }}>三队强度变化</Typography>
      {candidate.lineup.teams.map((team, index) => {
        const old = baseLineup.teams[index].strength;
        const next = team.strength;
        const change = old !== null && next !== null ? `（${signed(next - old)}）` : '';
        return (
          <Typography key={index} variant="body2" data-testid="support-team-strength">
            队伍{['一', '二', '三'][index]}：{strength(old)} → {strength(next)}{change}
          </Typography>
        );
      })}
    </Box>
  );
};

export const SupportCandidateRow = ({ name, gain, selected, onClick }: SupportCandidateRowProps) => (
  <Box component="li" sx={{ listStyle: 'none', mb: 0.5 }}>
    <ButtonBase
      onClick={onClick}
      aria-pressed={selected}
      sx={{
        display: 'flex',
        width: '100%',
        px: 1,
        py: 0.5,
        justifyContent: 'space-between',
        gap: 1,
        border: '1.5px solid',
        borderColor: selected ? 'primary.main' : 'divider',
        borderRadius: '8px',
        bgcolor: selected ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Typography component="span" data-testid="support-candidate" sx={{ fontWeight: 700 }}>{name}</Typography>
      <Typography component="span" variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        阵容评分 {signed(gain)}
      </Typography>
    </ButtonBase>
  </Box>
);
