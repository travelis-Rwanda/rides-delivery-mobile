import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import {
  AuthApiError,
  authApiBase,
  getAccount,
  getAuthenticated,
  getProofPhotoAuthenticated,
  postAuthenticated,
  isExpiredSession,
  signInWithPassword,
  updateAccount,
  changeAccountPassword,
  toggleAccountAvailability,
  type AccountProfile,
  type ProfileChanges,
} from './api';
import { clearToken, readToken, saveToken } from './tokenStorage';

const apiBase = authApiBase(process.env.EXPO_PUBLIC_RIDES_API_URL, __DEV__);

type Credential = { token: string; id: number };

type AuthState =
  | { status: 'unavailable' | 'loading' | 'restoreError' }
  | { status: 'signedOut'; notice?: string }
  | { status: 'signedIn'; account: AccountProfile; sessionId: number };

type AuthContextValue = {
  state: AuthState;
  busy: boolean;
  signIn: (login: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
  get: (path: `/${string}`, signal?: AbortSignal) => Promise<unknown>;
  post: (path: `/${string}`, body?: unknown) => Promise<unknown>;
  getProofPhoto: (requestId: string, signal?: AbortSignal) => Promise<string>;
  updateProfile: (changes: ProfileChanges) => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
  toggleAvailability: (available?: boolean) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
export const sessionKey = (id: number | undefined) =>
  ['rides-session', id] as const;

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [credential, setCredential] = useState<Credential | null>(null);
  const current = useRef<Credential | null>(null);
  const sequence = useRef(0);
  const [reading, setReading] = useState(Boolean(apiBase));
  const [storageError, setStorageError] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [ending, setEnding] = useState(false);
  const changing = useRef(false);
  const updatingAccount = useRef(false);

  const replaceCredential = useCallback(
    (token: string | null) => {
      const previous = current.current;
      const next = token ? { token, id: ++sequence.current } : null;
      current.current = next;
      setCredential(next);
      if (previous) {
        const filters = { queryKey: sessionKey(previous.id) };
        void queryClient.cancelQueries(filters);
        queryClient.removeQueries(filters);
      }
    },
    [queryClient],
  );

  useEffect(() => {
    if (!apiBase) return;
    let active = true;
    void readToken(apiBase)
      .then((token) => {
        if (active) replaceCredential(token);
      })
      .catch(() => {
        if (active) setStorageError(true);
      })
      .finally(() => {
        if (active) setReading(false);
      });
    return () => {
      active = false;
    };
  }, [replaceCredential, restoreAttempt]);

  const endSession = useCallback(
    async (expected: Credential | null, expired = false) => {
      if (current.current !== expected || changing.current) return;
      changing.current = true;
      setEnding(true);
      try {
        await clearToken();
      } catch {
        if (!expired)
          throw new Error(
            'Could not clear your sign-in on this device. Try again.',
          );
      } finally {
        changing.current = false;
        setEnding(false);
      }
      replaceCredential(null);
      setStorageError(false);
      setNotice(
        expired ? 'Your session ended. Sign in again to continue.' : undefined,
      );
    },
    [replaceCredential],
  );

  const profile = useQuery({
    queryKey: [...sessionKey(credential?.id), 'profile'],
    enabled: Boolean(apiBase && credential),
    queryFn: async ({ signal }) => {
      if (!apiBase || !credential) throw new Error('Sign in to continue.');
      try {
        return await getAccount(apiBase, credential.token, signal);
      } catch (error) {
        if (isExpiredSession(error)) await endSession(credential, true);
        throw error;
      }
    },
    retry: false,
  });

  const get = useCallback(
    async (path: `/${string}`, signal?: AbortSignal) => {
      if (!apiBase || !credential || current.current !== credential)
        throw new Error('Sign in to continue.');
      try {
        const result = await getAuthenticated(
          apiBase,
          credential.token,
          path,
          signal,
        );
        if (current.current !== credential)
          throw new Error('Your session changed. Sign in to continue.');
        return result;
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 401)
          await endSession(credential, true);
        throw error;
      }
    },
    [credential, endSession],
  );

  const getProofPhoto = useCallback(
    async (requestId: string, signal?: AbortSignal) => {
      if (!apiBase || !credential || current.current !== credential)
        throw new Error('Sign in to continue.');
      try {
        const result = await getProofPhotoAuthenticated(
          apiBase,
          credential.token,
          requestId,
          signal,
        );
        if (current.current !== credential)
          throw new Error('Your session changed. Sign in to continue.');
        return result;
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 401)
          await endSession(credential, true);
        throw error;
      }
    },
    [credential, endSession],
  );

  const post = useCallback(
    async (path: `/${string}`, body?: unknown) => {
      if (!apiBase || !credential || current.current !== credential)
        throw new Error('Sign in to continue.');
      try {
        const result = await postAuthenticated(
          apiBase,
          credential.token,
          path,
          body,
        );
        if (current.current !== credential)
          throw new Error('Your session changed. Sign in to continue.');
        return result;
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 401)
          await endSession(credential, true);
        throw error;
      }
    },
    [credential, endSession],
  );

  const signInMutation = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async ({
      login,
      password,
    }: {
      login: string;
      password: string;
    }) => {
      if (!apiBase) throw new Error('Sign-in is unavailable in this preview.');
      const { token } = await signInWithPassword(apiBase, login, password);
      try {
        await saveToken(apiBase, token);
      } catch {
        throw new Error(
          'Could not save your sign-in on this device. Try again.',
        );
      }
      setNotice(undefined);
      replaceCredential(token);
    },
  });

  async function accountMutation(
    work: (token: string) => Promise<AccountProfile | void>,
  ) {
    const expected = current.current;
    if (!apiBase || !expected || !profile.data)
      throw new Error('Sign in to continue.');
    if (updatingAccount.current)
      throw new Error('An account update is already in progress.');
    updatingAccount.current = true;
    try {
      const updated = await work(expected.token);
      if (current.current !== expected) return;
      if (updated) {
        const queryKey = [...sessionKey(expected.id), 'profile'];
        await queryClient.cancelQueries({ queryKey });
        if (current.current === expected) {
          queryClient.setQueryData(queryKey, updated);
          void queryClient.invalidateQueries({ queryKey });
        }
      }
    } catch (error) {
      if (
        error instanceof AuthApiError &&
        error.status === 401 &&
        error.code !== 'INVALID_PASSWORD'
      )
        await endSession(expected, true);
      throw error;
    } finally {
      updatingAccount.current = false;
    }
  }

  function updateProfile(changes: ProfileChanges) {
    return accountMutation((token) =>
      updateAccount(apiBase!, token, changes, profile.data!),
    );
  }

  function changePassword(currentPassword: string, newPassword: string) {
    return accountMutation((token) =>
      changeAccountPassword(apiBase!, token, currentPassword, newPassword),
    );
  }

  function toggleAvailability(available?: boolean) {
    return accountMutation(async (token) => {
      // The API toggles rather than setting a value. Read first so a retry or
      // another screen's update cannot turn an already-unavailable driver on.
      const latest = await getAccount(apiBase!, token);
      if (current.current?.token !== token)
        throw new Error('Your session changed. Sign in to continue.');
      if (available !== undefined && latest.isAvailable === available)
        return latest;
      const isAvailable = await toggleAccountAvailability(apiBase!, token);
      if (available !== undefined && isAvailable !== available)
        throw new Error(
          'Your availability changed while updating. Check your status and try again.',
        );
      return { ...latest, isAvailable };
    });
  }

  async function signIn(login: string, password: string) {
    if (changing.current) return;
    changing.current = true;
    try {
      await signInMutation.mutateAsync({ login, password });
    } finally {
      changing.current = false;
      signInMutation.reset();
    }
  }

  function retry() {
    if (credential) {
      void profile.refetch();
    } else {
      setStorageError(false);
      setReading(true);
      setRestoreAttempt((attempt) => attempt + 1);
    }
  }

  let state: AuthState;
  if (!apiBase) state = { status: 'unavailable' };
  else if (reading || (credential && profile.isPending))
    state = { status: 'loading' };
  else if (credential && profile.data)
    state = {
      status: 'signedIn',
      account: profile.data,
      sessionId: credential.id,
    };
  else if (storageError || profile.isError) state = { status: 'restoreError' };
  else state = { status: 'signedOut', notice };

  return (
    <AuthContext.Provider
      value={{
        state,
        busy:
          ending ||
          signInMutation.isPending ||
          (profile.isFetching && state.status !== 'signedIn'),
        signIn,
        signOut: () => endSession(current.current),
        retry,
        get,
        post,
        getProofPhoto,
        updateProfile,
        changePassword,
        toggleAvailability,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside AuthProvider');
  return auth;
}
