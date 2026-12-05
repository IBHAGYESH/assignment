import { Box, Paper, Stack, Typography } from '@mui/material';
import type { TaskSummary } from './types';

export interface SummaryStatsProps {
  summary: TaskSummary;
}

export function SummaryStats({ summary }: SummaryStatsProps) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      <Paper variant="outlined" sx={{ p: 2, minWidth: 160 }}>
        <Typography variant="overline">Total tasks</Typography>
        <Typography variant="h4" data-testid="summary-total">
          {summary.totalCount}
        </Typography>
      </Paper>
      <Paper variant="outlined" sx={{ p: 2, minWidth: 160 }}>
        <Typography variant="overline">Overdue</Typography>
        <Typography variant="h4" color="error.main" data-testid="summary-overdue">
          {summary.overdueCount}
        </Typography>
      </Paper>
      <Box sx={{ flex: 1 }} />
    </Stack>
  );
}
