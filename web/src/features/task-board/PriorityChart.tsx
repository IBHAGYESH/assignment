import { Box, Typography } from '@mui/material';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { priorityChartData, type TaskSummary } from './types';

export interface PriorityChartProps {
  summary: TaskSummary;
}

export function PriorityChart({ summary }: PriorityChartProps) {
  const data = priorityChartData(summary);
  const label = data
    .map((row) => `${row.priority} ${row.count}`)
    .join(', ');

  return (
    <Box
      role="img"
      aria-label={`Priority distribution: ${label}`}
      data-testid="priority-chart"
      sx={{ overflowX: 'auto' }}
    >
      <Typography variant="h6" component="h2" gutterBottom>
        Priority distribution
      </Typography>
      <BarChart width={360} height={220} data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="priority" />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Bar
          dataKey="count"
          fill="#1976d2"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </Box>
  );
}
