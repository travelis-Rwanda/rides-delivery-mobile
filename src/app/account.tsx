import { Redirect } from 'expo-router';
import { useAuth } from '../features/auth/AuthProvider';
import { workspaceProfile } from '../features/auth/routing';

export default function AccountRedirect() {
  const { state } = useAuth();
  return (
    <Redirect
      href={workspaceProfile(
        state.status === 'signedIn' ? state.account.role : undefined,
      )}
    />
  );
}
