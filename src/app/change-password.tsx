import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  Button,
  Field,
  Header,
  Page,
  PageScroll,
} from '../components/ui/primitives';
import { Text } from '../components/ui/Text';
import { useAuth } from '../features/auth/AuthProvider';

export default function ChangePasswordScreen() {
  const { changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const change = useMutation({
    mutationFn: async () => changePassword(currentPassword, newPassword),
    retry: false,
    gcTime: 0,
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      setVisible(false);
    },
  });
  function editPassword(setValue: (value: string) => void, value: string) {
    setValue(value);
    setError('');
    change.reset();
  }
  function submit() {
    setError('');
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Use at least 8 characters for your new password.');
      return;
    }
    if (newPassword !== confirmation) {
      setError('The new passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a different password.');
      return;
    }
    if (!change.isPending) change.mutate();
  }
  return (
    <Page avoidKeyboard>
      <Header title="Change password" />
      <PageScroll>
        <View className="gap-4 rounded-[24px] bg-card p-5">
          <Text className="text-sm leading-6 text-muted-foreground">
            Choose a password with at least 8 characters.
          </Text>
          <Field
            outlined
            label="Current password"
            placeholder="Enter your current password"
            value={currentPassword}
            onChangeText={(value) => editPassword(setCurrentPassword, value)}
            secureTextEntry={!visible}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!change.isPending}
          />
          <Field
            outlined
            label="New password"
            placeholder="Create a password (8+ characters)"
            value={newPassword}
            onChangeText={(value) => editPassword(setNewPassword, value)}
            secureTextEntry={!visible}
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!change.isPending}
          />
          <Field
            outlined
            label="Confirm new password"
            placeholder="Re-enter your new password"
            value={confirmation}
            onChangeText={(value) => editPassword(setConfirmation, value)}
            secureTextEntry={!visible}
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!change.isPending}
            onSubmitEditing={submit}
            returnKeyType="go"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide passwords' : 'Show passwords'}
            disabled={change.isPending}
            onPress={() => setVisible(!visible)}
            className="min-h-11 justify-center"
          >
            <Text className="text-sm font-medium text-primary">
              {visible ? 'Hide passwords' : 'Show passwords'}
            </Text>
          </Pressable>
          {(error || change.isError) && (
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {error || change.error?.message}
            </Text>
          )}
          {change.isSuccess && (
            <Text
              accessibilityLiveRegion="polite"
              className="text-sm text-success"
            >
              Your password has been changed.
            </Text>
          )}
          <Button
            label="Update password"
            loading={change.isPending}
            onPress={submit}
            icon={null}
          />
        </View>
      </PageScroll>
    </Page>
  );
}
