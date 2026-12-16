import { Tabs } from 'expo-router';
import { AnimatedTabBar } from '../../../components/navigation/AnimatedTabBar';
import { usePalette } from '../../../hooks/usePalette';

export default function DriverTabs() {
  const palette = usePalette();
  return (
    <Tabs
      detachInactiveScreens={false}
      tabBar={(props) => <AnimatedTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: false,
        animation: 'none',
        sceneStyle: { backgroundColor: palette.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Jobs' }} />
      <Tabs.Screen name="activity" options={{ title: 'Deliveries' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
