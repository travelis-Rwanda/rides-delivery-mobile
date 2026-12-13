import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  View,
} from 'react-native';

import { Icon } from '../../components/ui/Icon';
import { Text } from '../../components/ui/Text';
import { Field } from '../../components/ui/primitives';
import { usePalette } from '../../hooks/usePalette';
import { AddressPicker } from '../maps/components/AddressPicker';
import { resolveAddress } from '../maps/mapsApi';
import type { Coordinate, Place } from '../maps/places';

function nativeAddress(address: Location.LocationGeocodedAddress) {
  const street = [address.streetNumber, address.street]
    .filter(Boolean)
    .join(' ');
  return (
    address.formattedAddress?.trim() ||
    [
      ...new Set(
        [
          street || address.name,
          address.district,
          address.city ?? address.region,
        ]
          .map((part) => part?.trim())
          .filter(Boolean),
      ),
    ].join(', ')
  );
}

function locationError(error: unknown) {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  if (code === 1 || code === 'ERR_LOCATION_UNAUTHORIZED')
    return 'Allow location access in your device or browser settings, then try again. You can also use the map or enter your address.';
  if (code === 3)
    return 'Finding your location took too long. Try again or choose on the map.';
  return error instanceof Error && error.message.startsWith('Location ')
    ? error.message
    : 'We couldn’t find your current location. Try again, use the map, or enter your address.';
}

export function ProfileAddressField({
  value,
  onChange,
  disabled,
  onLocatingChange,
}: {
  value: string;
  onChange: (address: string) => void;
  disabled: boolean;
  onLocatingChange: (locating: boolean) => void;
}) {
  const palette = usePalette();
  const [mapOpen, setMapOpen] = useState(false);
  const [selected, setSelected] = useState<Place>();
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef<{
    controller: AbortController;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);

  useEffect(
    () => () => {
      active.current?.controller.abort();
      clearTimeout(active.current?.timer);
      active.current = null;
      onLocatingChange(false);
    },
    [onLocatingChange],
  );

  function cancelLookup() {
    active.current?.controller.abort();
    clearTimeout(active.current?.timer);
    active.current = null;
    setLocating(false);
    onLocatingChange(false);
  }

  function select(place: Place) {
    setSelected(place);
    onChange([place.label, place.detail].filter(Boolean).join(', '));
  }

  async function locateCurrentAddress() {
    if (active.current || disabled) return;
    Keyboard.dismiss();
    const request = {
      controller: new AbortController(),
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
    };
    active.current = request;
    const { signal } = request.controller;
    setMessage('');
    setLocating(true);
    onLocatingChange(true);
    try {
      if (Platform.OS !== 'web') {
        let permission = await Location.getForegroundPermissionsAsync();
        if (signal.aborted) return;
        if (!permission.granted && permission.canAskAgain)
          permission = await Location.requestForegroundPermissionsAsync();
        if (signal.aborted) return;
        if (!permission.granted)
          throw new Error(
            'Location access is denied. Allow access in Settings, or use the map or enter your address.',
          );
        const enabled = await Location.hasServicesEnabledAsync();
        if (signal.aborted) return;
        if (!enabled)
          throw new Error(
            'Location Services are off. Turn them on, or use the map or enter your address.',
          );
      }
      request.timer = setTimeout(() => {
        if (active.current !== request) return;
        cancelLookup();
        setMessage(
          'Finding your location took too long. Try again or choose on the map.',
        );
      }, 15000);

      let point: Coordinate;
      if (Platform.OS === 'web') {
        if (!navigator.geolocation)
          throw new Error(
            'Location is unavailable in this browser. Use the map or enter your address.',
          );
        point = await new Promise<Coordinate>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve(coords),
            reject,
            {
              enableHighAccuracy: true,
              maximumAge: 0,
              timeout: 15000,
            },
          );
        });
      } else {
        const { coords } = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
          mayShowUserSettingsDialog: false,
        });
        point = { latitude: coords.latitude, longitude: coords.longitude };
      }
      if (signal.aborted) return;
      let place: Place | undefined;
      if (Platform.OS !== 'web') {
        const [address] = await Location.reverseGeocodeAsync(point).catch(
          () => [],
        );
        if (signal.aborted) return;
        const label = address ? nativeAddress(address) : '';
        if (label) place = { ...point, label };
      }
      if (!place)
        place = await resolveAddress(point, signal).catch(() => undefined);
      if (signal.aborted) return;
      if (place) {
        select(place);
        setMessage('Current location added. Check the address before saving.');
      } else {
        setSelected({ ...point, label: 'Pinned location' });
        setMessage(
          'Your location was found. Add a building or landmark on the map to complete your address.',
        );
        setMapOpen(true);
      }
    } catch (error) {
      if (!signal.aborted) setMessage(locationError(error));
    } finally {
      clearTimeout(request.timer);
      if (active.current === request) {
        active.current = null;
        setLocating(false);
        onLocatingChange(false);
      }
    }
  }

  return (
    <View className="gap-2">
      <Field
        outlined
        label="Address (optional)"
        placeholder="Neighborhood, street, or building"
        value={value}
        multiline
        numberOfLines={3}
        editable={!disabled}
        onChangeText={(address) => {
          cancelLookup();
          setMessage('');
          setSelected(undefined);
          onChange(address);
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose profile address on map"
        disabled={disabled}
        onPress={() => {
          cancelLookup();
          Keyboard.dismiss();
          setMessage('');
          setMapOpen(true);
        }}
        className="min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border border-primary/25 bg-secondary px-4 py-3 active:opacity-60"
      >
        <Icon name="pin" size={18} color={palette.primary} />
        <Text className="text-xs font-medium text-primary">Choose on map</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Use current location for profile address"
        accessibilityState={{ busy: locating, disabled: disabled || locating }}
        disabled={disabled || locating}
        onPress={() => void locateCurrentAddress()}
        className="min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border border-primary/25 bg-secondary px-4 py-3 active:opacity-60"
      >
        {locating ? (
          <ActivityIndicator size="small" color={palette.primary} />
        ) : (
          <Icon name="pin" size={18} color={palette.primary} />
        )}
        <Text className="text-xs font-medium text-primary">
          {locating ? 'Finding your address…' : 'Use current location'}
        </Text>
      </Pressable>
      {locating && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-xs leading-5 text-muted-foreground"
        >
          Finding your current location and street address…
        </Text>
      )}
      {!!message && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-xs leading-5 text-muted-foreground"
        >
          {message}
        </Text>
      )}
      {mapOpen && (
        <AddressPicker
          title="Your address"
          addressOnly
          initial={selected}
          initialQuery={selected ? undefined : value}
          onClose={() => setMapOpen(false)}
          onSelect={(place) => {
            select(place);
            setMessage('');
            setMapOpen(false);
          }}
        />
      )}
    </View>
  );
}
