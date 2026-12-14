import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { authApiBase } from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { parseMatching } from './api';
import { matchingKey, parcelKey } from './ParcelProvider';
import {
  cancelParcelPayment,
  parsePaymentIntent,
  paymentInput,
  paymentOpen,
  readParcelPayment,
  startParcelPayment,
  type PaymentIO,
  type PaymentSnapshot,
} from './paymentApi';
import type { PaymentMethod } from '../payments/payment';
import { customerTripsKey, parcelTripKey } from './activityQueries';

const locks = new WeakMap<QueryClient, Set<string>>();
export const parcelPaymentKey = (sessionId: number | undefined, id: string) =>
  [...parcelKey(sessionId), 'payment', id] as const;

export function useParcelPayment(requestId: string) {
  const { state, get, post } = useAuth();
  const client = useQueryClient();
  const account = state.status === 'signedIn' ? state.account : null;
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const key = parcelPaymentKey(sessionId, requestId);
  const actionKey = [...key, 'write'];
  const base = authApiBase(process.env.EXPO_PUBLIC_RIDES_API_URL, __DEV__);
  const storageKey = `rides.parcel.payment-intent.v1:${encodeURIComponent(base ?? '')}:${account?.id}:${requestId}`;
  const active = useRef(true);
  const dispatching = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const io: PaymentIO = {
    get,
    post,
    readIntent: async () =>
      parsePaymentIntent(await AsyncStorage.getItem(storageKey)),
    saveIntent: async (intent) => {
      if (!active.current)
        throw new Error('Open the payment screen to continue.');
      await AsyncStorage.setItem(storageKey, JSON.stringify(intent));
    },
    clearIntent: () => AsyncStorage.removeItem(storageKey),
  };
  const payment = useQuery({
    queryKey: key,
    enabled: account?.role === 'customer',
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => readParcelPayment(io, requestId, signal),
    refetchInterval: (query) =>
      query.state.data?.unconfirmed ||
      (query.state.data?.payment &&
        paymentOpen(query.state.data.payment.status))
        ? 3000
        : false,
  });
  const busy = useIsMutating({ mutationKey: actionKey }) > 0;
  const write = useMutation({
    mutationKey: actionKey,
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    mutationFn: async (
      action:
        | { kind: 'pay'; method: PaymentMethod; phone: string }
        | { kind: 'cancel'; attemptId: string },
    ) => {
      if (!account || account.role !== 'customer' || sessionId === undefined)
        throw new Error(
          'Sign in with the customer account that owns this request.',
        );
      if (typeof navigator !== 'undefined' && navigator.onLine === false)
        throw new Error(
          'You are offline. Connect before sending a payment request.',
        );
      const held = locks.get(client) ?? new Set<string>();
      locks.set(client, held);
      const lock = storageKey;
      if (held.has(lock))
        throw new Error('A payment action is already being sent.');
      held.add(lock);
      try {
        await client.cancelQueries({ queryKey: key, exact: true });
        let result: PaymentSnapshot;
        if (action.kind === 'pay') {
          const input = paymentInput(action.method, action.phone);
          const matching = parseMatching(
            await get(`/delivery-requests/${requestId}/negotiation`),
            requestId,
          );
          if (!active.current)
            throw new Error('Open the payment screen to continue.');
          client.setQueryData(matchingKey(sessionId, requestId), matching);
          if (matching.status !== 'locked')
            throw new Error('Accept a driver’s offer before paying.');
          result = await startParcelPayment(io, requestId, input);
        } else {
          result = await cancelParcelPayment(io, requestId, action.attemptId);
        }
        await client.cancelQueries({ queryKey: key, exact: true });
        if (active.current) client.setQueryData(key, result);
        return result;
      } finally {
        held.delete(lock);
      }
    },
    onSettled: () => {
      if (active.current) {
        void client.invalidateQueries({ queryKey: key });
        void client.invalidateQueries({
          queryKey: customerTripsKey(sessionId),
        });
        void client.invalidateQueries({
          queryKey: parcelTripKey(sessionId, requestId),
        });
      }
    },
  });
  function submit(
    action: Parameters<typeof write.mutate>[0],
    success?: () => void,
  ) {
    if (dispatching.current || busy) return;
    dispatching.current = true;
    write.mutate(action, {
      onSuccess: () => success?.(),
      onSettled: () => {
        dispatching.current = false;
      },
    });
  }
  return { payment, write, submit, busy };
}
