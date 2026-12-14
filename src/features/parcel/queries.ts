import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { AuthApiError } from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { isParcelId, parseMatching, parseParcelJob } from './api';
import { matchingKey, parcelJobKey } from './ParcelProvider';

export function useParcelJob(id: string) {
  const { state, get } = useAuth();
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const customerId = state.status === 'signedIn' ? state.account.id : '';
  return useQuery({
    queryKey: parcelJobKey(sessionId, id),
    enabled: sessionId !== undefined && isParcelId(id),
    retry: false,
    queryFn: async ({ signal }) =>
      parseParcelJob(await get(`/delivery-requests/${id}`, signal), customerId),
  });
}

export function useParcelMatching(id: string, enabled: boolean) {
  const { state, get, post } = useAuth();
  const client = useQueryClient();
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const key = matchingKey(sessionId, id);
  const posting = useRef(false);
  const search = useQuery({
    queryKey: key,
    enabled: enabled && sessionId !== undefined && isParcelId(id),
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return parseMatching(
          await get(`/delivery-requests/${id}/negotiation`, signal),
          id,
        );
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: (query) =>
      query.state.data?.status === 'open' &&
      query.state.data.assignment.currentDriverId
        ? 5000
        : false,
  });
  const start = useMutation({
    mutationKey: [...key, 'start'],
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false)
        throw new Error(
          'You are offline. Connect to the internet before finding a driver.',
        );
      if (posting.current)
        throw new Error('A driver search is already under way.');
      posting.current = true;
      try {
        const data = parseMatching(
          await post(`/delivery-requests/${id}/negotiation`),
          id,
        );
        client.setQueryData(key, data);
        return data;
      } catch (error) {
        // Starting a search is not idempotent. Recover an existing search via GET,
        // including when POST succeeded but its response was lost.
        try {
          const data = parseMatching(
            await get(`/delivery-requests/${id}/negotiation`),
            id,
          );
          client.setQueryData(key, data);
          return data;
        } catch {
          throw error;
        }
      } finally {
        posting.current = false;
      }
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
    },
  });
  return { search, start };
}
