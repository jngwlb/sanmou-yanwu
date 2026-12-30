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
import type { ExperimentOutcomeData } from '../../types/matchOutcomeData';

const percent = (value: number | null): string => value === null ? '—' : `${(value * 100).toFixed(1)}%`;
const groupName = (group: 'legacy' | 'optimized'): string => group === 'legacy' ? '旧版（基线）' : '新版（优化）';

const ExperimentOutcomeAnalytics = ({ data }: { data: ExperimentOutcomeData }) => (
  <Box component="section" aria-labelledby="experiment-outcome-title" sx={{ mt: 3 }} data-testid="experiment-outcome-analytics">
    <Typography id="experiment-outcome-title" component="h3" variant="h3" gutterBottom>
      新旧版本整局随机对照
    </Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
      每次新开演武按 1:1 随机分组并固定到整局结束。第 6、8 轮后的至少两队获胜计为晋级，第 10 轮后的至少两队获胜计为整场胜利；平局不计胜。仅已知回填进入结果率分母，分配数和回填率同时公开。
    </Typography>
    <Alert severity="info" sx={{ mb: 2 }}>
      已记录 {data.assignment_count} 次整局分配。未知结果不补胜、不补负；样本不足时不给组间差值。
    </Alert>
    {data.rows.length === 0 ? (
      <Alert severity="info">真实晋级率与整场胜率待积累，当前没有可统计的随机分组赛果。</Alert>
    ) : (
      <Card>
        <CardContent>
          <TableContainer role="region" aria-label="随机对照真实赛果表格，可滚动" tabIndex={0}>
            <Table size="small" stickyHeader sx={{ minWidth: 1180 }} aria-label="新旧版本随机分组的真实晋级率与整场胜率">
              <TableHead>
                <TableRow>
                  <TableCell>实验／卡库</TableCell>
                  <TableCell>阶段</TableCell>
                  <TableCell>分组</TableCell>
                  <TableCell align="right">整局分配</TableCell>
                  <TableCell align="right">合格会话</TableCell>
                  <TableCell align="right">回填（率）</TableCell>
                  <TableCell align="right">已知整场</TableCell>
                  <TableCell align="right">晋级率／整场胜率</TableCell>
                  <TableCell align="right">结果率 95% 区间</TableCell>
                  <TableCell>新版−旧版及 95% 区间</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.rows.flatMap((row) => row.groups.map((group) => (
                  <TableRow key={`${row.experiment_id}-${row.model_version}-${row.catalog_version}-${row.stage}-${group.experiment_group}`} data-testid="experiment-outcome-row">
                    <TableCell>
                      <Typography variant="caption" component="div">{row.experiment_id}</Typography>
                      <Typography variant="caption" component="div" color="text.secondary">{row.catalog_version}</Typography>
                    </TableCell>
                    <TableCell>第 {row.stage} 轮后</TableCell>
                    <TableCell>{groupName(group.experiment_group)}</TableCell>
                    <TableCell align="right">{group.assignment_count}</TableCell>
                    <TableCell align="right">{group.eligible_session_count}</TableCell>
                    <TableCell align="right">{group.submission_count}（{percent(group.backfill_rate)}）</TableCell>
                    <TableCell align="right">{group.known_match_count}</TableCell>
                    <TableCell align="right">{percent(group.match_win_rate)}</TableCell>
                    <TableCell align="right">
                      {group.match_win_ci95 ? `［${percent(group.match_win_ci95[0])}，${percent(group.match_win_ci95[1])}］` : '—'}
                    </TableCell>
                    <TableCell>
                      {group.experiment_group === 'optimized' && (
                        row.comparison
                          ? `${percent(row.comparison.difference)}［${percent(row.comparison.ci95_low)}，${percent(row.comparison.ci95_high)}］；旧版 ${row.comparison.legacy_sample_count}／新版 ${row.comparison.optimized_sample_count}`
                          : `样本不足（两组各至少 ${data.minimum_comparison_support} 个已知整场）`
                      )}
                    </TableCell>
                  </TableRow>
                )))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    )}
  </Box>
);

export default ExperimentOutcomeAnalytics;
