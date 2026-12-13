import { useMutation } from '@tanstack/react-query';
import { Modal, Pressable, ScrollView, View } from 'react-native';

import { Icon } from '../../components/ui/Icon';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/primitives';
import { usePalette } from '../../hooks/usePalette';
import { useAuth } from '../auth/AuthProvider';

export function LogoutDialog({ onClose }: { onClose: () => void }) {
  const { signOut } = useAuth();
  const palette = usePalette();
  const logout = useMutation({
    mutationFn: signOut,
    retry: false,
    onSuccess: onClose,
  });
  const dismiss = () => {
    if (!logout.isPending) onClose();
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      accessibilityLabel="Log out of Rides?"
      onRequestClose={dismiss}
    >
      <View className="flex-1 bg-black/70">
        <ScrollView
          bounces={false}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingHorizontal: 24,
            paddingVertical: 48,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss logout dialog"
            disabled={logout.isPending}
            onPress={dismiss}
            className="absolute inset-0"
          />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={dismiss}
            className="mx-auto w-full max-w-md gap-5 rounded-[28px] border border-border bg-card p-6"
          >
            <View className="h-14 w-14 items-center justify-center rounded-[18px] bg-destructive/10">
              <Icon name="logout" size={25} color={palette.destructive} />
            </View>
            <View className="gap-2">
              <Text
                accessibilityRole="header"
                className="text-[23px] font-medium leading-8 tracking-[-0.5px] text-foreground"
              >
                Log out of Rides?
              </Text>
              <Text className="text-[12px] leading-[21px] text-muted-foreground">
                You’ll need to sign in again to access your account and
                deliveries.
              </Text>
            </View>
            {logout.isError && (
              <Text
                accessibilityRole="alert"
                className="text-sm text-destructive"
              >
                {logout.error.message}
              </Text>
            )}
            <View className="gap-3">
              <Button
                label="Log out"
                danger
                loading={logout.isPending}
                onPress={() => logout.mutate()}
                icon={null}
              />
              <Button
                label="Stay signed in"
                secondary
                disabled={logout.isPending}
                onPress={dismiss}
                icon={null}
              />
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
