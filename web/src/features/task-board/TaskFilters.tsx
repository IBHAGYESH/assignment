import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField
} from '@mui/material';
import type { SelectChangeEvent } from '@mui/material/Select';
import { EMPTY_FILTERS, type TaskFilters as Filters, type TaskSummary } from './types';

export interface TaskFiltersProps {
  filters: Filters;
  statuses: TaskSummary['countsByStatus'];
  assignees: TaskSummary['tasksPerAssignee'];
  onChange: (filters: Filters) => void;
}

const priorities = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' }
];

function selectValue(event: SelectChangeEvent<string>): string {
  return event.target.value;
}

export function TaskFilters({
  filters,
  statuses,
  assignees,
  onChange
}: TaskFiltersProps) {
  const hasFilters = Object.entries(filters).some(([, value]) => value !== '');

  return (
    <Box
      component="section"
      aria-label="Task filters"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 2,
        alignItems: 'center'
      }}
    >
      <FormControl size="small" sx={{ minWidth: 160 }}>
        <InputLabel id="status-filter-label">Status</InputLabel>
        <Select
          labelId="status-filter-label"
          label="Status"
          value={filters.statusId}
          onChange={(event) =>
            onChange({ ...filters, statusId: selectValue(event) })
          }
        >
          <MenuItem value="">All statuses</MenuItem>
          {statuses.map((row) => (
            <MenuItem key={row.status.id} value={row.status.id}>
              {row.status.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <FormControl size="small" sx={{ minWidth: 180 }}>
        <InputLabel id="assignee-filter-label">Assignee</InputLabel>
        <Select
          labelId="assignee-filter-label"
          label="Assignee"
          value={filters.assigneeMembershipId}
          onChange={(event) =>
            onChange({
              ...filters,
              assigneeMembershipId: selectValue(event)
            })
          }
        >
          <MenuItem value="">All assignees</MenuItem>
          {assignees.map((row) => (
            <MenuItem key={row.membership.id} value={row.membership.id}>
              {row.membership.user.displayName}
              {row.membership.removedAt ? ' (removed)' : ''}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <FormControl size="small" sx={{ minWidth: 140 }}>
        <InputLabel id="priority-filter-label">Priority</InputLabel>
        <Select
          labelId="priority-filter-label"
          label="Priority"
          value={filters.priority}
          onChange={(event) =>
            onChange({ ...filters, priority: selectValue(event) })
          }
        >
          <MenuItem value="">All priorities</MenuItem>
          {priorities.map((priority) => (
            <MenuItem key={priority.value} value={priority.value}>
              {priority.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <TextField
        size="small"
        label="Due from"
        type="date"
        value={filters.dueDateFrom}
        onChange={(event) =>
          onChange({ ...filters, dueDateFrom: event.target.value })
        }
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ minWidth: 160 }}
      />

      <TextField
        size="small"
        label="Due to"
        type="date"
        value={filters.dueDateTo}
        onChange={(event) =>
          onChange({ ...filters, dueDateTo: event.target.value })
        }
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ minWidth: 160 }}
      />

      <Button
        variant="outlined"
        onClick={() => onChange(EMPTY_FILTERS)}
        disabled={!hasFilters}
      >
        Clear filters
      </Button>
    </Box>
  );
}
