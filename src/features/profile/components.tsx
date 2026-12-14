import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Icon, type IconName } from '../../components/ui/Icon';
import { Text } from '../../components/ui/Text';
import { usePalette } from '../../hooks/usePalette';

export function ProfileSection({
  title,
  description,
  action,
  children,
}: PropsWithChildren<{
  title: string;
  description?: string;
  action?: ReactNode;
}>) {
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-3 px-1">
        <View className="flex-1 gap-1">
          <Text
            accessibilityRole="header"
            className="text-[15px] font-medium text-foreground"
          >
            {title}
          </Text>
          {description && (
            <Text className="text-xs leading-5 text-muted-foreground">
              {description}
            </Text>
          )}
        </View>
        {action}
      </View>
      <View className="overflow-hidden rounded-[22px] border border-border bg-card">
        {children}
      </View>
    </View>
  );
}

export function ProfileDetail({
  label,
  value,
  icon,
  last = false,
}: {
  label: string;
  value: string;
  icon?: IconName;
  last?: boolean;
}) {
  const palette = usePalette();
  return (
    <View className="flex-row items-start gap-3 px-4">
      {icon && (
        <View className="mt-5 h-9 w-9 items-center justify-center rounded-xl bg-background">
          <Icon name={icon} size={18} color={palette['muted-foreground']} />
        </View>
      )}
      <View
        className={`min-w-0 flex-1 gap-1 py-4 ${last ? '' : 'border-b border-border'}`}
      >
        <Text className="text-[11px] text-muted-foreground">{label}</Text>
        <Text selectable className="text-[13px] leading-[21px] text-foreground">
          {value}
        </Text>
      </View>
    </View>
  );
}

export function ProfileChoice({
  label,
  selected,
  onPress,
  disabled,
  multiple = false,
  icon,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled: boolean;
  multiple?: boolean;
  icon?: IconName;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      disabled={disabled}
      onPress={onPress}
      style={{ width: '48%' }}
      className={`min-h-14 flex-row items-center gap-2 rounded-[14px] border px-3 py-3 active:opacity-70 ${selected ? 'border-primary bg-secondary' : 'border-border bg-background'}`}
    >
      {icon && (
        <Icon
          name={icon}
          size={19}
          color={selected ? palette.primary : palette['muted-foreground']}
        />
      )}
      <Text
        className={`flex-1 text-[12px] leading-[18px] ${selected ? 'font-medium text-primary' : 'text-foreground'}`}
      >
        {label}
      </Text>
      <View
        className={`h-[18px] w-[18px] items-center justify-center border ${multiple ? 'rounded-md' : 'rounded-full'} ${selected ? 'border-primary bg-primary' : 'border-muted-foreground'}`}
      >
        {selected && (
          <Icon name="check" size={12} color={palette['primary-foreground']} />
        )}
      </View>
    </Pressable>
  );
}

export function ProfileAction({
  label,
  description,
  icon,
  onPress,
  disabled = false,
  destructive = false,
}: {
  label: string;
  description?: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-[76px] flex-row items-center gap-3 px-4 py-4 active:opacity-60 ${disabled ? 'opacity-50' : ''}`}
    >
      <View
        className={`h-10 w-10 items-center justify-center rounded-[14px] ${destructive ? 'bg-destructive/10' : 'bg-secondary'}`}
      >
        <Icon
          name={icon}
          size={20}
          color={destructive ? palette.destructive : palette.primary}
        />
      </View>
      <View className="flex-1 gap-1">
        <Text
          className={`text-[13px] font-medium ${destructive ? 'text-destructive' : 'text-foreground'}`}
        >
          {label}
        </Text>
        {description && (
          <Text className="text-[11px] leading-[17px] text-muted-foreground">
            {description}
          </Text>
        )}
      </View>
      <Icon name="chevron" size={17} color={palette['muted-foreground']} />
    </Pressable>
  );
}
