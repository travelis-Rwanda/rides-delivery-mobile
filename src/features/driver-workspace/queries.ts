import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useAuth, sessionKey } from '../auth/AuthProvider';
import { AuthApiError } from '../auth/api';
import { parseMatching, isParcelId } from '../parcel/api';
import { parseTrips } from '../parcel/tripApi';
import { negotiationVersion } from '../parcel/negotiation';
import {
  advanceDriverTrip,
  parseDriverAssignments,
  parseDriverTrip,
  respondAsDriver,
  uncertainDriverResponse,
  type DriverResponse,
  type DriverTripAction,
} from './api';

export const driverKey = (session: number | undefined) =>
  [...sessionKey(session), 'driver'] as const;
export const driverJobKey = (session: number | undefined, id: string) =>
  [...driverKey(session), 'job', id] as const;
export const driverMatchingKey = (session: number | undefined, id: string) =>
  [...driverKey(session), 'negotiation', id] as const;
export const driverTripKey = (session: number | undefined, id: string) =>
  [...driverKey(session), 'trip', id] as const;
const locks = new WeakMap<QueryClient, Set<string>>();
export function useDriverLists() {
  const { state, get } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const driver =
    state.status === 'signedIn' && state.account.role === 'driver'
      ? state.account.id
      : null;
  const jobs = useQuery({
    queryKey: [...driverKey(session), 'jobs'],
    enabled: !!driver,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      parseDriverAssignments(await get('/drivers/me/jobs', signal), driver!),
    refetchInterval: 5000,
  });
  const trips = useQuery({
    queryKey: [...driverKey(session), 'trips'],
    enabled: !!driver,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const data = parseTrips(await get('/trips?role=driver', signal));
      if (data.some((t) => t.driverId !== driver))
        throw new Error(
          'The delivery list contains a different driver’s trip.',
        );
      return data;
    },
    refetchInterval: 5000,
  });
  return { jobs, trips };
}
export function useDriverDetail(id: string) {
  const { state, get } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const driver =
    state.status === 'signedIn' && state.account.role === 'driver'
      ? state.account.id
      : null;
  const enabled = !!driver && isParcelId(id);
  const matching = useQuery({
    queryKey: driverMatchingKey(session, id),
    enabled,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const n = parseMatching(
        await get(`/delivery-requests/${id}/negotiation`, signal),
        id,
      );
      if (n.assignment.currentDriverId !== driver)
        throw new Error('This job is no longer assigned to you.');
      return n;
    },
    refetchInterval: 5000,
  });
  const trip = useQuery({
    queryKey: driverTripKey(session, id),
    enabled,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return parseDriverTrip(await get(`/trips/${id}`, signal), id, driver!);
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: (q) =>
      q.state.data?.status === 'completed' ? false : 5000,
  });
  return { matching, trip };
}
export function useDriverAction(id: string) {
  const { state, get, post } = useAuth();
  const client = useQueryClient();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const driver =
    state.status === 'signedIn' && state.account.role === 'driver'
      ? state.account.id
      : null;
  const actionKey = [...driverKey(session), 'action', id];
  const barrierKey = [...driverKey(session), 'uncertain-response', id];
  const busy = useIsMutating({ mutationKey: actionKey }) > 0;
  const active = useRef(true),
    dispatching = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const barrier = useQuery<string | null>({
    queryKey: barrierKey,
    queryFn: () => null,
    initialData: null,
    enabled: false,
    gcTime: Infinity,
  });
  const mutation = useMutation({
    mutationKey: actionKey,
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    mutationFn: async (
      action:
        | { type: 'offer'; intent: DriverResponse }
        | { type: 'trip'; intent: DriverTripAction },
    ) => {
      if (!driver)
        throw new Error(
          'Sign in with the driver account assigned to this delivery.',
        );
      if (typeof navigator !== 'undefined' && navigator.onLine === false)
        throw new Error('Connect to the internet before updating this job.');
      const held = locks.get(client) ?? new Set<string>();
      locks.set(client, held);
      const lock = JSON.stringify(actionKey);
      if (held.has(lock))
        throw new Error('An update is already being sent for this job.');
      held.add(lock);
      const matchingKey = driverMatchingKey(session, id);
      try {
        await client.cancelQueries({ queryKey: matchingKey, exact: true });
        await client.cancelQueries({
          queryKey: driverTripKey(session, id),
          exact: true,
        });
        if (action.type === 'offer') {
          const before = parseMatching(
            await get(`/delivery-requests/${id}/negotiation`),
            id,
          );
          const version = negotiationVersion(before),
            blocked = client.getQueryData<string | null>(barrierKey);
          if (blocked === version)
            throw new Error(
              'Your previous response is still unconfirmed. Refresh the job before responding again.',
            );
          if (!active.current)
            throw new Error('Open the assigned job to continue.');
          try {
            const result = await respondAsDriver(
              { get, post },
              id,
              driver,
              action.intent,
            );
            await client.cancelQueries({ queryKey: matchingKey, exact: true });
            if (active.current) {
              if (result) client.setQueryData(matchingKey, result);
              client.setQueryData(barrierKey, null);
            }
            return result;
          } catch (error) {
            if (active.current && uncertainDriverResponse(error))
              client.setQueryData(barrierKey, version);
            throw error;
          }
        }
        const result = await advanceDriverTrip(
          { get, post },
          id,
          driver,
          action.intent,
        );
        await client.cancelQueries({
          queryKey: driverTripKey(session, id),
          exact: true,
        });
        if (active.current)
          client.setQueryData(driverTripKey(session, id), result);
        return result;
      } finally {
        held.delete(lock);
      }
    },
    onSettled: () => {
      if (active.current)
        void client.invalidateQueries({ queryKey: driverKey(session) });
    },
  });
  function submit(
    action: Parameters<typeof mutation.mutate>[0],
    success?: () => void,
  ) {
    if (dispatching.current || busy) return;
    dispatching.current = true;
    mutation.mutate(action, {
      onSuccess: () => success?.(),
      onSettled: () => {
        dispatching.current = false;
      },
    });
  }
  return { mutation, submit, busy, barrier: barrier.data };
}
