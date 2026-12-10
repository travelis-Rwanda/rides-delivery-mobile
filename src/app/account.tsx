import { useState } from 'react';
import { View } from 'react-native';

import { Button, Header, Page, PageScroll } from '../components/ui/primitives';
import { Text } from '../components/ui/Text';
import { useAuth } from '../features/auth/AuthProvider';

export default function AccountScreen() {
  const { state, busy, signOut } = useAuth();
  const [error, setError] = useState('');

  if (state.status !== 'signedIn') return null;
  const { account } = state;

  async function submit() {
    setError('');
    try {
      await signOut();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not sign out. Try again.',
      );
    }
  }

  return (
    <Page>
      <Header title="Account" />
      <PageScroll>
        <View className="gap-4 py-5">
          <View className="gap-1 rounded-[20px] bg-card p-5">
            <Text className="text-xl font-medium text-foreground">
              {account.username}
            </Text>
            <Text className="text-sm text-muted-foreground">
              {account.email}
            </Text>
          </View>
          {!!error && (
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {error}
            </Text>
          )}
          <Button
            label="Sign out"
            secondary
            loading={busy}
            onPress={() => void submit()}
            icon={null}
          />
        </View>
      </PageScroll>
    </Page>
  );
}
