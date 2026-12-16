import { Stack } from 'expo-router';

import { usePalette } from '../../hooks/usePalette';

export default function DriverWorkspaceLayout() {
  const palette = usePalette();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="jobs/[id]" />
    </Stack>
  );
}
