import { View } from 'react-native';
import { Text } from '../../components/ui/Text';
import type { DeliveryRequest } from '../delivery/model';
import { contactLine } from '../delivery/contact';

export function ParcelDetails({ request }: { request: DeliveryRequest }) {
  const rows = [
    ['Pickup', request.pickup],
    ['Delivery', request.destination],
    [
      'Pickup contact',
      request.pickupContact ? contactLine(request.pickupContact) : '',
    ],
    [
      'Receiver',
      request.receiverContact ? contactLine(request.receiverContact) : '',
    ],
    ['Parcel', `${request.size} · ${request.description}`],
    [
      'Handover',
      request.method === 'collection'
        ? 'Collection point drop-off'
        : 'Driver pickup',
    ],
    [
      'Priority',
      request.urgent
        ? 'Urgent · nearest eligible driver'
        : 'Standard · lowest opening offer',
    ],
    [
      'Packaging',
      request.packaging
        ? 'Requested · charged separately from the agreed fare'
        : 'Not requested',
    ],
    ...(request.notes ? [['Delivery notes', request.notes]] : []),
  ];
  return (
    <View className="overflow-hidden rounded-[22px] border border-border bg-card px-5">
      {rows.map(([label, value], index) => (
        <View
          key={label}
          className={`gap-1 py-4 ${index ? 'border-t border-border' : ''}`}
        >
          <Text className="text-[11px] text-muted-foreground">{label}</Text>
          <Text
            selectable
            className="text-[13px] leading-[21px] text-foreground"
          >
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}
