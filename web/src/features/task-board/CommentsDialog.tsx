import { useEffect, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  List,
  ListItem,
  ListItemText,
  Skeleton,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import { CommentsDocument } from '../../generated/graphql';
import { useAddComment } from './useAddComment';
import type { TaskNode } from './types';

export interface CommentsDialogProps {
  open: boolean;
  task: TaskNode | null;
  organizationId: string;
  canComment: boolean;
  onClose: () => void;
}

export function CommentsDialog({
  open,
  task,
  organizationId,
  canComment,
  onClose
}: CommentsDialogProps) {
  const [body, setBody] = useState('');
  const addComment = useAddComment({ organizationId });
  const commentsQuery = useQuery(CommentsDocument, {
    variables: {
      organizationId,
      taskId: task?.id ?? ''
    },
    skip: !open || !task,
    fetchPolicy: 'cache-and-network'
  });

  useEffect(() => {
    if (!open) {
      setBody('');
      addComment.reset();
    }
  }, [open, task?.id, addComment.reset]);

  if (!task) {
    return null;
  }

  const trimmedBody = body.trim();
  const bodyLength = [...trimmedBody].length;
  const validationError =
    bodyLength === 0
      ? 'Comment cannot be empty'
      : bodyLength > 2000
        ? 'Comment must be 2,000 characters or fewer'
        : null;
  const comments = commentsQuery.data?.comments ?? [];

  const submit = async (): Promise<void> => {
    if (validationError || addComment.loading) {
      return;
    }

    const commentId = await addComment.execute(task.id, trimmedBody);

    if (commentId) {
      setBody('');
      await commentsQuery.refetch();
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Comments: {task.title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {commentsQuery.loading && comments.length === 0 ? (
            <Stack spacing={1} data-testid="comments-loading">
              <Skeleton variant="rounded" height={64} />
              <Skeleton variant="rounded" height={64} />
            </Stack>
          ) : null}

          {commentsQuery.error ? (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={() => void commentsQuery.refetch()}>
                  Retry
                </Button>
              }
            >
              Could not load comments.
            </Alert>
          ) : null}

          {!commentsQuery.loading && !commentsQuery.error && comments.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No comments yet.
            </Typography>
          ) : null}

          {comments.length > 0 ? (
            <List disablePadding>
              {comments.map((comment, index) => (
                <div key={comment.id}>
                  {index > 0 ? <Divider component="li" /> : null}
                  <ListItem alignItems="flex-start" disableGutters>
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
                          <Typography variant="subtitle2">
                            {comment.author?.user.displayName ?? 'Removed member'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {new Date(comment.createdAt).toLocaleString()}
                          </Typography>
                        </Stack>
                      }
                      secondary={comment.body}
                    />
                  </ListItem>
                </div>
              ))}
            </List>
          ) : null}

          {canComment ? (
            <Stack spacing={1}>
              <Divider />
              <TextField
                label="Comment"
                multiline
                minRows={3}
                value={body}
                onChange={(event) => {
                  setBody(event.target.value);
                  addComment.reset();
                }}
                helperText={`${bodyLength}/2,000`}
                error={Boolean(validationError) && body.length > 0}
                fullWidth
              />
              {validationError && body.length > 0 ? (
                <Typography variant="caption" color="error">
                  {validationError}
                </Typography>
              ) : null}
              {addComment.error ? (
                <Alert severity="error">{addComment.error}</Alert>
              ) : null}
            </Stack>
          ) : (
            <Alert severity="info" data-testid="comments-viewer-readonly">
              Viewers can read comments but cannot post.
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        {canComment ? (
          <Button
            variant="contained"
            onClick={() => void submit()}
            disabled={Boolean(validationError) || addComment.loading}
          >
            {addComment.loading ? 'Adding…' : 'Add comment'}
          </Button>
        ) : null}
      </DialogActions>
    </Dialog>
  );
}
