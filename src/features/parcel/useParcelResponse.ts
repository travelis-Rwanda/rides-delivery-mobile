import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { AuthApiError } from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { parseMatching, parseParcelOffer, type ParcelMatching } from './api';
import { matchingKey } from './ParcelProvider';
import {
  assertParcelResponse,
  negotiationVersion,
  responseObserved,
  type ParcelResponse,
} from './negotiation';

type Barrier = { version: string; message: string };
const locks = new WeakMap<QueryClient, Set<string>>();

export function useParcelResponse(
  requestId: string,
  negotiation: ParcelMatching | null | undefined,
) {
  const { state, get, post } = useAuth();
  const client = useQueryClient();
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const role = state.status === 'signedIn' ? state.account.role : undefined;
  const key = matchingKey(sessionId, requestId);
  const actionKey = [...key, 'respond'];
  const barrierKey = useMemo(
    () => [...matchingKey(sessionId, requestId), 'response-barrier'],
    [sessionId, requestId],
  );
  const active = useRef(true);
  const dispatching = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, [sessionId]);
  const barrier = useQuery<Barrier | null>({
    queryKey: barrierKey,
    queryFn: () => null,
    initialData: null,
    enabled: false,
    gcTime: Infinity,
  });
  const busy = useIsMutating({ mutationKey: actionKey }) > 0;
  const version = negotiation ? negotiationVersion(negotiation) : null;
  useEffect(() => {
    if (
      !busy &&
      barrier.data &&
      version !== null &&
      barrier.data.version !== version
    )
      client.setQueryData(barrierKey, null);
  }, [busy, barrier.data, version, client, barrierKey]);

  async function publish(data: ParcelMatching) {
    await client.cancelQueries({ queryKey: key, exact: true });
    if (!active.current)
      throw new Error('Your session changed. Sign in to continue.');
    client.setQueryData(key, data);
  }
  const respond = useMutation({
    mutationKey: actionKey,
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    mutationFn: async (response: ParcelResponse) => {
      if (role !== 'customer' || sessionId === undefined)
        throw new Error(
          'Sign in with the customer account that owns this request.',
        );
      if (typeof navigator !== 'undefined' && navigator.onLine === false)
        throw new Error(
          'You are offline. Connect before responding to an offer.',
        );
      if (client.getQueryData<Barrier | null>(barrierKey))
        throw new Error(
          'Refresh the negotiation before making another response.',
        );
      const held = locks.get(client) ?? new Set<string>();
      locks.set(client, held);
      const lock = JSON.stringify(key);
      if (held.has(lock))
        throw new Error('An offer response is already being sent.');
      held.add(lock);
      let before: ParcelMatching | undefined;
      let attempted = false;
      let confirmed = false;
      try {
        const cached = client.getQueryData<ParcelMatching | null>(key);
        if (!cached) throw new Error('Load the current driver offer first.');
        assertParcelResponse(cached, response);
        await client.cancelQueries({ queryKey: key, exact: true });
        // Check the latest turn before sending. expectedOfferId also protects
        // the gap between this read and the write on the updated backend.
        before = parseMatching(
          await get(`/delivery-requests/${requestId}/negotiation`),
          requestId,
        );
        await publish(before);
        assertParcelResponse(before, response);
        if (!active.current)
          throw new Error('Your session changed. Sign in to continue.');
        attempted = true;
        if (response.kind === 'accept') {
          const result = parseMatching(
            await post(`/offers/${response.offerId}/accept`),
            requestId,
          );
          if (!responseObserved(before, result, response))
            throw new Error('The offer response could not be confirmed.');
          confirmed = true;
          await publish(result);
          client.setQueryData(barrierKey, null);
          return result;
        }
        const result = await post(
          `/delivery-requests/${requestId}/negotiation/offers`,
          { amount: response.amount, expectedOfferId: response.offerId },
        );
        // Deployed handlers return one Offer, while older Swagger describes a
        // Negotiation. Support either response, then read authoritative counts.
        if (result && typeof result === 'object' && 'offers' in result) {
          const snapshot = parseMatching(result, requestId);
          if (!responseObserved(before, snapshot, response))
            throw new Error('The counteroffer could not be confirmed.');
        } else {
          const offer = parseParcelOffer(result);
          if (
            offer.by !== 'customer' ||
            offer.amount !== response.amount ||
            offer.driverId !== before.assignment.currentDriverId
          )
            throw new Error('The counteroffer could not be confirmed.');
        }
        confirmed = true;
        const fresh = parseMatching(
          await get(`/delivery-requests/${requestId}/negotiation`),
          requestId,
        );
        await publish(fresh);
        client.setQueryData(barrierKey, null);
        return fresh;
      } catch (error) {
        let latest: ParcelMatching | undefined;
        if (attempted && before && active.current) {
          try {
            latest = parseMatching(
              await get(`/delivery-requests/${requestId}/negotiation`),
              requestId,
            );
            await publish(latest);
            if (responseObserved(before, latest, response)) {
              client.setQueryData(barrierKey, null);
              return latest;
            }
          } catch {
            /* Keep the last verified state; never replay a POST. */
          }
          const rejected =
            error instanceof AuthApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 408;
          if (
            !rejected &&
            (!latest ||
              negotiationVersion(before) === negotiationVersion(latest))
          ) {
            const message = confirmed
              ? 'Your response was sent, but the updated negotiation could not be loaded. Refresh the status before responding again.'
              : 'We couldn’t confirm your response. Refresh the status before responding again; it will not be sent automatically.';
            if (active.current)
              client.setQueryData<Barrier>(barrierKey, {
                version: negotiationVersion(before),
                message,
              });
          }
        }
        throw error;
      } finally {
        held.delete(lock);
      }
    },
  });
  function submit(response: ParcelResponse, onSuccess?: () => void) {
    if (dispatching.current || busy || barrier.data) return;
    dispatching.current = true;
    respond.mutate(response, {
      onSuccess: () => onSuccess?.(),
      onSettled: () => {
        dispatching.current = false;
      },
    });
  }
  return { respond, submit, busy, barrier: barrier.data };
}
