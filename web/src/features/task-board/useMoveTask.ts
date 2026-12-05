import { useCallback, useState } from 'react';
import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  MoveTaskDocument,
  type MoveTaskMutation,
  type MoveTaskMutationVariables
} from '../../generated/graphql';
import type { MoveRequest } from './move-logic';

export interface UseMoveTaskOptions {
  organizationId: string;
}

export function useMoveTask({ organizationId }: UseMoveTaskOptions) {
  const client = useApolloClient();
  const [moveTask, { loading }] = useMutation<
    MoveTaskMutation,
    MoveTaskMutationVariables
  >(MoveTaskDocument);
  const [error, setError] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<MoveRequest | null>(null);

  const execute = useCallback(
    async (move: MoveRequest) => {
      if (loading) {
        return;
      }

      setLastMove(move);
      setError(null);

      try {
        await moveTask({
          variables: {
            input: {
              organizationId,
              taskId: move.taskId,
              targetStatusId: move.targetStatusId,
              targetPosition: move.targetPosition
            }
          }
        });
        await client.refetchQueries({
          include: ['TaskColumn', 'TaskSummary']
        });
      } catch (moveError) {
        setError(
          moveError instanceof Error ? moveError.message : 'Could not move task'
        );
      }
    },
    [client, loading, moveTask, organizationId]
  );

  const retry = useCallback(async () => {
    if (lastMove) {
      await execute(lastMove);
    }
  }, [execute, lastMove]);

  return {
    execute,
    retry,
    loading,
    error,
    lastMove
  };
}
