import { useLocalSearchParams } from 'expo-router';
import { DriverJob } from '../../../features/driver-workspace/DriverJob';

export default function DriverJobScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <DriverJob key={id} id={id} />;
}
