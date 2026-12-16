import { useRef } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Button } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { Icon } from '../../components/ui/Icon';
import { usePalette } from '../../hooks/usePalette';

export function DriverUnavailableDialog({
  busy,
  error,
  onConfirm,
  onClose,
}: {
  busy: boolean;
  error?: string;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const palette = usePalette();
  const sending = useRef(false);
  const close = () => {
    if (!busy && !sending.current) onClose();
  };
  async function confirm() {
    if (busy || sending.current) return;
    sending.current = true;
    try {
      await onConfirm();
    } catch {
      /* The caller's mutation supplies the inline error. */
    } finally {
      sending.current = false;
    }
  }
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      accessibilityLabel="Go unavailable?"
      onRequestClose={close}
    >
      <View className="flex-1 bg-black/70">
        <ScrollView
          bounces={false}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingHorizontal: 24,
            paddingVertical: 40,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss availability dialog"
            disabled={busy}
            onPress={close}
            className="absolute inset-0"
          />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            className="mx-auto w-full max-w-md gap-5 rounded-[28px] border border-border bg-card p-6"
          >
            <View className="h-14 w-14 items-center justify-center rounded-[18px] bg-warning-muted">
              <Icon name="clock" size={25} color={palette.warning} />
            </View>
            <Text
              accessibilityRole="header"
              className="text-[23px] font-medium leading-8 text-foreground"
            >
              Go unavailable?
            </Text>
            <Text className="text-sm leading-6 text-muted-foreground">
              Take a break from new delivery matching.
            </Text>
            <View className="gap-4 rounded-[18px] bg-background p-4">
              <Effect
                title="New searches will skip you"
                description="You won’t be included when a customer starts a new driver search."
              />
              <Effect
                title="Assigned jobs stay with you"
                description="Current assignments and deliveries are not cancelled. You can still respond to offers and finish your deliveries."
              />
              <Effect
                title="Come back when you’re ready"
                description="Choose Go available to be included in new driver searches again."
              />
            </View>
            {!!error && (
              <Text
                accessibilityRole="alert"
                className="text-xs leading-5 text-destructive"
              >
                {error}
              </Text>
            )}
            <Button
              label="Yes, go unavailable"
              loading={busy}
              onPress={() => void confirm()}
              icon={null}
            />
            <Button
              label="Stay available"
              secondary
              disabled={busy}
              onPress={close}
              icon={null}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Effect({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-medium text-foreground">{title}</Text>
      <Text className="text-xs leading-5 text-muted-foreground">
        {description}
      </Text>
    </View>
  );
}
