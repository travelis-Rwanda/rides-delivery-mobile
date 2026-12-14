import {
  useMutation,
  useQuery,
  useQueryClient,
  useIsMutating,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { AuthApiError } from '../auth/api';
import { useAuth, sessionKey } from '../auth/AuthProvider';
import { isParcelId } from './api';
import {
  parseTrip,
  parseTrips,
  performTripAction,
  type TripAction,
} from './tripApi';

export const customerTripsKey = (session: number | undefined) =>
  [...sessionKey(session), 'trips', 'customer'] as const;
export const parcelTripKey = (session: number | undefined, id: string) =>
  [...sessionKey(session), 'parcel', 'trip', id] as const;
const locks = new WeakMap<QueryClient, Set<string>>();

export function useActivityRefresh(refetch: () => unknown) {
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refetch();
    });
    return () => sub.remove();
  }, [refetch]);
}
export function useCustomerTrips() {
  const { state, get } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  return useQuery({
    queryKey: customerTripsKey(session),
    enabled: state.status === 'signedIn' && state.account.role === 'customer',
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      parseTrips(await get('/trips?role=customer', signal)),
    refetchInterval: 10000,
  });
}
export function useParcelTrip(id: string, enabled: boolean) {
  const { state, get } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  return useQuery({
    queryKey: parcelTripKey(session, id),
    enabled: enabled && session !== undefined && isParcelId(id),
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return parseTrip(await get(`/trips/${id}`, signal), id);
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: (q) =>
      q.state.data?.status === 'completed' ? false : 5000,
  });
}
export function useTripAction(id: string) {
  const { state, get, post } = useAuth();
  const client = useQueryClient();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const key = parcelTripKey(session, id);
  const actionKey = [...key, 'action'];
  const active = useRef(true),
    dispatching = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const busy = useIsMutating({ mutationKey: actionKey }) > 0;
  const action = useMutation({
    mutationKey: actionKey,
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: async (intent: TripAction) => {
      if (state.status !== 'signedIn' || state.account.role !== 'customer')
        throw new Error(
          'Sign in with the customer account that owns this delivery.',
        );
      if (typeof navigator !== 'undefined' && navigator.onLine === false)
        throw new Error(
          'Connect to the internet before updating your delivery.',
        );
      const held = locks.get(client) ?? new Set<string>();
      locks.set(client, held);
      const lock = JSON.stringify(key);
      if (held.has(lock))
        throw new Error('A delivery update is already being sent.');
      held.add(lock);
      try {
        await client.cancelQueries({ queryKey: key, exact: true });
        const result = await performTripAction({ get, post }, id, intent);
        await client.cancelQueries({ queryKey: key, exact: true });
        if (active.current) client.setQueryData(key, result);
        return result;
      } finally {
        held.delete(lock);
      }
    },
    onSettled: () => {
      if (!active.current) return;
      void client.invalidateQueries({ queryKey: key, exact: true });
      void client.invalidateQueries({ queryKey: customerTripsKey(session) });
    },
  });
  function submit(intent: TripAction, success?: () => void) {
    if (dispatching.current || busy) return;
    dispatching.current = true;
    action.mutate(intent, {
      onSuccess: () => success?.(),
      onSettled: () => {
        dispatching.current = false;
      },
    });
  }
  return { action, submit, busy };
}
