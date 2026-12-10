import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, View } from 'react-native';

import { Button, EmptyState } from '../../../components/ui/primitives';
import { Text } from '../../../components/ui/Text';
import { usePalette } from '../../../hooks/usePalette';
import { sessionKey, useAuth } from '../../auth/AuthProvider';
import { formatMoney } from '../services';

const statuses = {
  booked: 'Booked',
  'on-the-way': 'On the way',
  'in-transit': 'In transit',
  delivered: 'Delivered',
  completed: 'Completed',
} as const;

type Trip = {
  requestId: string;
  status: keyof typeof statuses;
  createdAt: string;
  total: number;
};

function isTrip(value: unknown): value is Trip {
  if (typeof value !== 'object' || value === null) return false;
  const { requestId, status, createdAt, total } = value as Partial<Trip>;
  return (
    typeof requestId === 'string' &&
    typeof status === 'string' &&
    Object.hasOwn(statuses, status) &&
    typeof createdAt === 'string' &&
    Number.isFinite(Date.parse(createdAt)) &&
    Number.isSafeInteger(total)
  );
}

export function TripActivity({ past }: { past: boolean }) {
  const { state, get } = useAuth();
  const palette = usePalette();
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const role = state.status === 'signedIn' ? state.account.role : undefined;
  const trips = useQuery({
    queryKey: [...sessionKey(sessionId), 'trips'],
    enabled: sessionId !== undefined,
    queryFn: async ({ signal }) => {
      const result = await get(
        `/trips?role=${role === 'driver' ? 'driver' : 'customer'}`,
        signal,
      );
      if (!Array.isArray(result) || !result.every(isTrip))
        throw new Error(
          'The delivery service returned an unexpected response.',
        );
      return result;
    },
  });

  if (trips.isPending) {
    return (
      <View className="items-center gap-4 py-16">
        <ActivityIndicator color={palette.primary} />
        <Text className="text-sm text-muted-foreground">
          Loading your deliveries…
        </Text>
      </View>
    );
  }
  if (trips.isError) {
    return (
      <EmptyState
        icon="help"
        title="Couldn’t load deliveries"
        description="Check your connection and try again."
      >
        <Button
          label="Try again"
          loading={trips.isFetching}
          onPress={() => void trips.refetch()}
        />
      </EmptyState>
    );
  }

  const visible = trips.data.filter(
    (trip) => (trip.status === 'completed') === past,
  );
  if (visible.length === 0) {
    return (
      <EmptyState
        icon={past ? 'clock' : 'parcel'}
        title={past ? 'No completed deliveries' : 'No active deliveries'}
        description={
          past
            ? 'Completed trips will appear here.'
            : 'Your booked and in-progress trips will appear here.'
        }
      />
    );
  }

  return (
    <View className="gap-3">
      {visible.map((trip) => (
        <View
          key={trip.requestId}
          className="flex-row items-center gap-4 rounded-[20px] bg-card p-5"
        >
          <View className="flex-1 gap-1">
            <Text className="text-sm font-medium text-foreground">
              {statuses[trip.status]}
            </Text>
            <Text className="text-xs text-muted-foreground">
              {new Date(trip.createdAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })}
            </Text>
          </View>
          <Text className="text-sm font-medium text-foreground">
            {formatMoney(trip.total)}
          </Text>
        </View>
      ))}
    </View>
  );
}
