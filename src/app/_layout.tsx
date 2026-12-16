import '../../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { colorScheme } from 'nativewind';
import { useEffect, useState } from 'react';
import { Appearance, Platform, View, useColorScheme } from 'react-native';

import { colors } from '../constants/colors';
import { AuthProvider, useAuth } from '../features/auth/AuthProvider';
import { DeliveryProvider } from '../features/delivery/DeliveryProvider';
import { NegotiationProvider } from '../features/negotiation/NegotiationProvider';
import { MerchantCartProvider } from '../features/merchants/MerchantCartProvider';
import { PaymentProvider } from '../features/payments/PaymentProvider';
import { ShopWorkspaceProvider } from '../features/shop-workspace/ShopWorkspaceProvider';
import { TripProvider } from '../features/trips/TripProvider';
import { usePalette } from '../hooks/usePalette';
import { ParcelProvider } from '../features/parcel/ParcelProvider';

void SplashScreen.preventAutoHideAsync();
// Set Android's window/decor background before any screen can transition.
// A navigation theme only paints views inside that native surface.
void SystemUI.setBackgroundColorAsync(
  colors[Appearance.getColorScheme() === 'dark' ? 'dark' : 'light'].background,
);

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: false } },
      }),
  );
  const palette = usePalette();
  const systemScheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts([
    {
      fontFamily: 'Stolzl',
      fontDefinitions: [
        { path: require('../../assets/fonts/Stolzl-Regular.ttf'), weight: 400 },
        { path: require('../../assets/fonts/Stolzl-Medium.ttf'), weight: 500 },
        { path: require('../../assets/fonts/Stolzl-Bold.ttf'), weight: 700 },
      ],
    },
  ]);

  useEffect(() => {
    if (fontsLoaded || fontError) void SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    // Keep NativeWind's web class in sync without overriding native Appearance.
    if (Platform.OS === 'web') colorScheme.set(systemScheme ?? 'light');
  }, [systemScheme]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.background);
  }, [palette.background]);

  const backgroundStyle = { flex: 1, backgroundColor: palette.background };

  if (!fontsLoaded && !fontError) return <View style={backgroundStyle} />;

  const baseTheme = systemScheme === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <View style={backgroundStyle}>
      <ThemeProvider
        value={{
          ...baseTheme,
          colors: {
            ...baseTheme.colors,
            background: palette.background,
            card: palette.card,
            text: palette.foreground,
            border: palette.border,
            primary: palette.primary,
            notification: palette.destructive,
          },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ParcelProvider>
              <DeliveryProvider>
                <NegotiationProvider>
                  <PaymentProvider>
                    <TripProvider>
                      <ShopWorkspaceProvider>
                        <MerchantCartProvider>
                          <StatusBar style="auto" />
                          <AppStack />
                        </MerchantCartProvider>
                      </ShopWorkspaceProvider>
                    </TripProvider>
                  </PaymentProvider>
                </NegotiationProvider>
              </DeliveryProvider>
            </ParcelProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </View>
  );
}

function AppStack() {
  const { state } = useAuth();
  const palette = usePalette();
  const signedIn = state.status === 'signedIn';
  const driver = state.status === 'signedIn' && state.account.role === 'driver';
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: Platform.OS === 'android' ? 'slide_from_right' : 'default',
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo="login">
        <Stack.Protected guard={!driver} redirectTo="driver-workspace">
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard={driver} redirectTo="(tabs)">
          <Stack.Screen name="driver-workspace" />
        </Stack.Protected>
        <Stack.Screen name="account" />
        <Stack.Screen name="parcel/review" />
        <Stack.Screen name="parcel/[id]" />
        <Stack.Screen name="parcel/payment/[id]" />
        <Stack.Screen name="change-password" />
        <Stack.Screen name="browse/[service]" />
        <Stack.Screen name="confirmed/[id]" />
        <Stack.Screen name="delivery/[service]" />
        <Stack.Screen name="merchant/[id]" />
        <Stack.Screen name="negotiate/[id]" />
        <Stack.Screen name="payment/[id]" />
        <Stack.Screen name="request/[id]" />
        <Stack.Screen name="track/[id]" />
        <Stack.Screen name="restaurant-workspace" />
        <Stack.Screen name="shop-workspace" />
        <Stack.Screen name="+not-found" />
      </Stack.Protected>
      <Stack.Protected
        guard={!signedIn}
        redirectTo={driver ? 'driver-workspace' : '(tabs)'}
      >
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}
