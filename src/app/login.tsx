import { LinearGradient } from 'expo-linear-gradient';
import { Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  SlideInDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '../components/ui/Brand';
import { KeyboardScroll } from '../components/ui/KeyboardScroll';
import { Button, Field } from '../components/ui/primitives';
import { Text } from '../components/ui/Text';
import { useAuth } from '../features/auth/AuthProvider';
import { workspaceHome } from '../features/auth/routing';
import { usePalette } from '../hooks/usePalette';

const deliveryMap = require('../../assets/brand/sign-in-map.png');
const sheetEntrance = SlideInDown.duration(420)
  .easing(Easing.out(Easing.cubic))
  .reduceMotion(ReduceMotion.System);

export default function LoginScreen() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { state, busy, signIn, signOut, retry } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [viewportHeight, setViewportHeight] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [brandHeight, setBrandHeight] = useState(42);
  if (state.status === 'signedIn')
    return <Redirect href={workspaceHome(state.account.role)} />;

  const ready = state.status === 'signedOut';
  const checking = state.status === 'loading';
  const restoreFailed = state.status === 'restoreError';
  const editable = ready && !busy;
  const heroTop = insets.top + 16;
  const heroBottom = 12;
  const roomForMap =
    (viewportHeight || height) -
    (sheetHeight || 345) -
    brandHeight -
    heroTop -
    heroBottom;
  const artworkSize = Math.max(
    0,
    Math.min(width * 0.91, height * 0.42, 420, roomForMap),
  );
  const statusMessage =
    state.status === 'unavailable'
      ? 'Sign-in is unavailable until the delivery API is configured.'
      : restoreFailed
        ? 'We couldn’t check your session. Try again when you’re connected.'
        : state.status === 'signedOut'
          ? state.notice
          : undefined;

  async function submit() {
    if (!editable) return;
    if (!login.trim() || !password) {
      setError('Enter your email, username, or phone number and password.');
      return;
    }

    setError('');
    try {
      await signIn(login, password);
      setPassword('');
      setShowPassword(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not sign in. Try again.',
      );
    }
  }

  async function clearStoredSession() {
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
    <KeyboardAvoidingView
      behavior="padding"
      enabled={Platform.OS !== 'web'}
      onLayout={(event) =>
        setViewportHeight(Math.floor(event.nativeEvent.layout.height))
      }
      style={styles.screen}
    >
      <StatusBar style="light" />
      <LinearGradient
        colors={['#061437', '#103579', '#245AC5']}
        locations={[0, 0.52, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardScroll backgroundColor="transparent" keyboardOnly>
        <View
          className="shrink-0 grow items-center justify-center"
          style={{ paddingTop: heroTop, paddingBottom: heroBottom }}
        >
          <View
            className="flex-row items-center gap-2.5"
            onLayout={(event) =>
              setBrandHeight(Math.ceil(event.nativeEvent.layout.height))
            }
          >
            <BrandMark size={42} />
            <View>
              <Text className="text-[24px] font-bold leading-7 tracking-[-0.6px] text-white">
                Rides
              </Text>
              <Text className="text-[10px] font-medium tracking-[2px] text-[#c1d7ff]">
                DELIVERY
              </Text>
            </View>
          </View>
          <Image
            source={deliveryMap}
            accessible={false}
            resizeMode="contain"
            style={{ width: artworkSize, height: artworkSize }}
          />
        </View>

        <Animated.View
          entering={sheetEntrance}
          onLayout={(event) =>
            setSheetHeight(Math.ceil(event.nativeEvent.layout.height))
          }
          style={[
            styles.sheet,
            {
              backgroundColor: palette.card,
              paddingBottom: Math.max(insets.bottom, 24),
              paddingLeft: Math.max(insets.left + 20, 24),
              paddingRight: Math.max(insets.right + 20, 24),
            },
          ]}
        >
          <View
            accessible={false}
            style={[
              styles.handle,
              { backgroundColor: palette['muted-foreground'] },
            ]}
          />
          <Text
            accessibilityRole="header"
            className="mb-4 text-[30px] font-bold leading-[38px] tracking-[-1px] text-foreground"
          >
            Sign in
          </Text>
          <View className="gap-3">
            <Field
              label="Email, username, or phone number"
              value={login}
              onChangeText={setLogin}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect={false}
              editable={editable}
              placeholder="Email, username, or phone"
              style={{ backgroundColor: palette.background }}
            />
            <Field
              label="Password"
              labelAction={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                  disabled={!editable}
                  hitSlop={14}
                  onPress={() => setShowPassword((visible) => !visible)}
                >
                  <Text className="text-xs font-medium text-primary">
                    {showPassword ? 'Hide' : 'Show'}
                  </Text>
                </Pressable>
              }
              value={password}
              onChangeText={setPassword}
              autoComplete="current-password"
              autoCapitalize="none"
              secureTextEntry={!showPassword}
              editable={editable}
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              placeholder="Enter your password"
              style={{ backgroundColor: palette.background }}
            />
            {(error || statusMessage || checking) && (
              <Text
                accessibilityRole={checking ? undefined : 'alert'}
                accessibilityLiveRegion="polite"
                className={
                  error
                    ? 'text-sm text-destructive'
                    : 'text-sm text-muted-foreground'
                }
              >
                {error || statusMessage || 'Checking your session…'}
              </Text>
            )}
            {restoreFailed ? (
              <>
                <Button
                  label="Try again"
                  disabled={busy}
                  onPress={retry}
                  icon={null}
                />
                <Button
                  label="Clear session"
                  secondary
                  loading={busy}
                  onPress={() => void clearStoredSession()}
                  icon={null}
                />
              </>
            ) : (
              <Button
                label="Sign in"
                disabled={!ready}
                loading={busy || checking}
                onPress={() => void submit()}
              />
            )}
          </View>
        </Animated.View>
      </KeyboardScroll>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#061437',
  },
  sheet: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    paddingTop: 10,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 15,
    opacity: 0.45,
  },
});
