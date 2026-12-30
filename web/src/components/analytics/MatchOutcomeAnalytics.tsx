import {
  Alert,
  Box,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { MatchOutcomeData } from '../../types/matchOutcomeData';
import ExperimentOutcomeAnalytics from './ExperimentOutcomeAnalytics';

const percent = (value: number | null): string => value === null ? '—' : `${(value * 100).toFixed(1)}%`;

const MatchOutcomeAnalytics = ({ data }: { data: MatchOutcomeData }) => (
  <Box component="section" aria-labelledby="match-outcome-title" sx={{ mb: 4 }} data-testid="match-outcome-analytics">
    <Typography id="match-outcome-title" component="h2" variant="h2" gutterBottom>
      自愿真实赛果回填
    </Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
      按模型、卡库和阶段分开统计；整场得分率把平局按半胜，整场胜率不把平局计胜。观察性关联，不能据此推断因果。
    </Typography>
    <Alert severity="info" sx={{ mb: 2 }}>
      共 {data.summary.submission_count} 份回填，{data.summary.known_match_count} 份具有已知整场结果。采纳与未采纳的差值不是随机对照实验。
    </Alert>
    <Card>
      <CardContent>
        <TableContainer role="region" aria-label="真实赛果统计表格，可滚动" tabIndex={0}>
          <Table size="small" stickyHeader sx={{ minWidth: 1180 }} aria-label="按版本和阶段的真实赛果统计">
            <TableHead>
              <TableRow>
                <TableCell>模型／卡库</TableCell>
                <TableCell>阶段</TableCell>
                <TableCell align="right">合格会话</TableCell>
                <TableCell align="right">回填（率）</TableCell>
                <TableCell align="right">已知整场</TableCell>
                <TableCell align="right">整场胜率</TableCell>
                <TableCell align="right">整场得分率</TableCell>
                <TableCell align="right">单队胜／负／平</TableCell>
                <TableCell align="right">采纳率</TableCell>
                <TableCell>采纳差值及 95% 区间</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={`${row.model_version}-${row.catalog_version}-${row.stage}`}>
                  <TableCell>
                    <Typography variant="caption" component="div">{row.model_version}</Typography>
                    <Typography variant="caption" component="div" color="text.secondary">{row.catalog_version}</Typography>
                  </TableCell>
                  <TableCell>第 {row.stage} 轮后</TableCell>
                  <TableCell align="right">{row.eligible_session_count}</TableCell>
                  <TableCell align="right">{row.submission_count}（{percent(row.backfill_rate)}）</TableCell>
                  <TableCell align="right">{row.known_match_count}</TableCell>
                  <TableCell align="right">{percent(row.match_win_rate)}</TableCell>
                  <TableCell align="right">{percent(row.match_score_rate)}</TableCell>
                  <TableCell align="right">{percent(row.team_win_rate)}／{percent(row.team_loss_rate)}／{percent(row.team_draw_rate)}</TableCell>
                  <TableCell align="right">{percent(row.adoption_rate)}</TableCell>
                  <TableCell>
                    {row.comparison
                      ? `${percent(row.comparison.difference)}［${percent(row.comparison.ci95_low)}，${percent(row.comparison.ci95_high)}］；采纳 ${row.comparison.adopted_sample_count}／未采纳 ${row.comparison.unadopted_sample_count}`
                      : `样本不足（两组各至少 ${data.minimum_comparison_support} 个已知整场）`}
                  </TableCell>
                </TableRow>
              ))}
              {data.rows.length === 0 && (
                <TableRow><TableCell colSpan={10} align="center">暂无真实赛果回填</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
    <ExperimentOutcomeAnalytics data={data.experiments} />
  </Box>
);

export default MatchOutcomeAnalytics;
