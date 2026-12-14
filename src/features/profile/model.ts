import type { ProfileChanges } from '../auth/api';

export const genderLabels = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
  prefer_not_to_say: 'Prefer not to say',
};

export function cleanProfile(changes: ProfileChanges): ProfileChanges {
  const compact = changes.phoneNumber.replace(/[\s().-]/g, '');
  const phoneNumber = /^0\d{9}$/.test(compact)
    ? `+250${compact.slice(1)}`
    : compact;
  return {
    ...changes,
    username: changes.username.trim(),
    email: changes.email.trim(),
    phoneNumber,
    address: changes.address?.trim() || null,
  };
}

export function profileErrors(changes: ProfileChanges): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!changes.username || changes.username.length > 50)
    errors.username = 'Use between 1 and 50 characters.';
  if (
    changes.email.length > 255 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(changes.email)
  )
    errors.email = 'Enter a valid email address.';
  if (!/^\+250[0-9]{9}$/.test(changes.phoneNumber))
    errors.phoneNumber = 'Enter a Rwanda number, such as +250788123456.';
  return errors;
}

export function accountDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
