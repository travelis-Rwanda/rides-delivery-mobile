import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { authApiBase } from '../auth/api';
import { sessionKey, useAuth } from '../auth/AuthProvider';
import type { DeliveryRequest } from '../delivery/model';
import {
  isParcelId,
  parcelPayload,
  parseParcelJob,
  uncertainCreation,
  type ParcelJob,
} from './api';

export const parcelKey = (sessionId: number | undefined) =>
  [...sessionKey(sessionId), 'parcel'] as const;
export const parcelJobKey = (sessionId: number | undefined, id: string) =>
  [...parcelKey(sessionId), 'job', id] as const;
export const matchingKey = (sessionId: number | undefined, id: string) =>
  [...parcelKey(sessionId), 'matching', id] as const;

type Plan = {
  details: DeliveryRequest;
  createdId?: string;
  uncertain?: boolean;
};
type ParcelContextValue = {
  plan: Plan | null;
  setPlan: (details: DeliveryRequest) => void;
  create: () => Promise<ParcelJob>;
  creating: boolean;
  createError: Error | null;
  rememberRequest: (id: string) => Promise<void>;
  ids: string[];
  loading: boolean;
  storageWarning: string;
};
const Context = createContext<ParcelContextValue | null>(null);

export function ParcelProvider({ children }: PropsWithChildren) {
  const { state } = useAuth();
  return (
    <ParcelSession
      key={state.status === 'signedIn' ? state.sessionId : 'signedOut'}
    >
      {children}
    </ParcelSession>
  );
}

function ParcelSession({ children }: PropsWithChildren) {
  const { state, post, get } = useAuth();
  const client = useQueryClient();
  const account = state.status === 'signedIn' ? state.account : null;
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const base = authApiBase(process.env.EXPO_PUBLIC_RIDES_API_URL, __DEV__);
  const storageKey =
    account && base
      ? `rides.parcel.references.v1:${encodeURIComponent(base)}:${account.id}`
      : null;
  const [plan, updatePlan] = useState<Plan | null>(null);
  const planRef = useRef<Plan | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const idsRef = useRef<string[]>([]);
  const [loading, setLoading] = useState(Boolean(storageKey));
  const [storageWarning, setStorageWarning] = useState('');
  const ready = useRef<Promise<void>>(Promise.resolve());
  const unreadable = useRef(false);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const active = useRef(true);
  const flight = useRef<Promise<ParcelJob> | null>(null);

  useEffect(() => {
    active.current = true;
    if (storageKey)
      ready.current = AsyncStorage.getItem(storageKey)
        .then((stored) => {
          const parsed: unknown = stored ? JSON.parse(stored) : [];
          if (!Array.isArray(parsed) || !parsed.every(isParcelId))
            throw new Error('Invalid parcel references');
          idsRef.current = [...new Set([...idsRef.current, ...parsed])];
          if (active.current) setIds(idsRef.current);
        })
        .catch(() => {
          unreadable.current = true;
          if (active.current)
            setStorageWarning(
              'Saved request shortcuts could not be loaded. New requests can still be opened using their request reference.',
            );
        })
        .finally(() => {
          if (active.current) setLoading(false);
        });
    return () => {
      active.current = false;
    };
  }, [storageKey]);

  function setPlan(details: DeliveryRequest) {
    if (flight.current)
      throw new Error('Your request is being created. Please wait.');
    if (
      planRef.current?.details.id === details.id &&
      (planRef.current.createdId || planRef.current.uncertain)
    )
      throw new Error(
        'This plan has already been submitted. Open its review to check the request.',
      );
    const next = { details };
    planRef.current = next;
    updatePlan(next);
    createMutation.reset();
  }

  const remember = useCallback(
    async (id: string) => {
      await ready.current;
      if (!active.current || !isParcelId(id)) return;
      if (idsRef.current.includes(id)) return;
      idsRef.current = [id, ...idsRef.current.filter((item) => item !== id)];
      if (active.current) setIds(idsRef.current);
      if (!storageKey || unreadable.current) return;
      const write = writes.current.then(() =>
        AsyncStorage.setItem(storageKey, JSON.stringify(idsRef.current)),
      );
      writes.current = write.catch(() => {});
      try {
        await write;
      } catch {
        if (active.current)
          setStorageWarning(
            'Your request was created, but its shortcut could not be saved on this device. Keep the request reference shown below.',
          );
      }
    },
    [storageKey],
  );

  const createMutation = useMutation({
    mutationKey: [...parcelKey(sessionId), 'create'],
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: async (payload: ReturnType<typeof parcelPayload>) => {
      if (!account || account.role !== 'customer')
        throw new Error('Sign in with a customer account to send a parcel.');
      return parseParcelJob(
        await post('/delivery-requests', payload),
        account.id,
      );
    },
    onSuccess: (job) => {
      if (!active.current) return;
      client.setQueryData(parcelJobKey(sessionId, job.id), job);
      const next = planRef.current && { ...planRef.current, createdId: job.id };
      planRef.current = next;
      updatePlan(next);
      void remember(job.id);
    },
    onError: (error) => {
      if (!active.current || !planRef.current || !uncertainCreation(error))
        return;
      const next = { ...planRef.current, uncertain: true };
      planRef.current = next;
      updatePlan(next);
    },
  });

  async function create(): Promise<ParcelJob> {
    if (flight.current) return flight.current;
    if (typeof navigator !== 'undefined' && navigator.onLine === false)
      throw new Error(
        'You are offline. Connect to the internet before creating your request.',
      );
    const current = planRef.current;
    if (!current || !account || account.role !== 'customer')
      return Promise.reject(
        new Error('Prepare your parcel details using a customer account.'),
      );
    if (current.createdId)
      return client.ensureQueryData({
        queryKey: parcelJobKey(sessionId, current.createdId),
        queryFn: async () =>
          parseParcelJob(
            await get(`/delivery-requests/${current.createdId}`),
            account.id,
          ),
      });
    if (current.uncertain)
      return Promise.reject(
        new Error(
          'We could not confirm whether your request was created. Please contact support before submitting it again.',
        ),
      );
    const payload = parcelPayload(current.details);
    const promise = createMutation.mutateAsync(payload).finally(() => {
      flight.current = null;
    });
    flight.current = promise;
    return promise;
  }

  return (
    <Context.Provider
      value={{
        plan,
        setPlan,
        create,
        creating: createMutation.isPending,
        createError: createMutation.error,
        rememberRequest: remember,
        ids,
        loading,
        storageWarning,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useParcel() {
  const value = useContext(Context);
  if (!value) throw new Error('ParcelProvider is required');
  return value;
}
