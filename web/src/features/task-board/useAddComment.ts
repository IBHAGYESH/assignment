import { useCallback, useState } from 'react';
import { useMutation } from '@apollo/client/react';
import {
  AddCommentDocument,
  type AddCommentMutation,
  type AddCommentMutationVariables
} from '../../generated/graphql';

export interface UseAddCommentOptions {
  organizationId: string;
}

export function useAddComment({ organizationId }: UseAddCommentOptions) {
  const [addComment, { loading }] = useMutation<
    AddCommentMutation,
    AddCommentMutationVariables
  >(AddCommentDocument);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(
    async (taskId: string, body: string): Promise<string | null> => {
      if (loading) {
        return null;
      }

      setError(null);

      try {
        const result = await addComment({
          variables: {
            input: {
              organizationId,
              taskId,
              body
            }
          }
        });
        return result.data?.addComment ?? null;
      } catch (commentError) {
        setError(
          commentError instanceof Error
            ? commentError.message
            : 'Could not add comment'
        );
        return null;
      }
    },
    [addComment, loading, organizationId]
  );

  const reset = useCallback(() => setError(null), []);

  return {
    execute,
    loading,
    error,
    reset
  };
}
