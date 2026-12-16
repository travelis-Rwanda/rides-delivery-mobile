import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';

import { Icon, type IconName } from '../../components/ui/Icon';
import { Text } from '../../components/ui/Text';
import {
  Button,
  Field,
  Footer,
  Header,
  Page,
  PageScroll,
} from '../../components/ui/primitives';
import {
  categories,
  genders,
  type AccountProfile,
  type ProfileChanges,
} from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { LogoutDialog } from './LogoutDialog';
import { ProfileAddressField } from './ProfileAddressField';
import {
  ProfileAction,
  ProfileChoice,
  ProfileDetail,
  ProfileSection,
} from './components';
import {
  accountDate,
  cleanProfile,
  genderLabels,
  profileErrors,
} from './model';
import { usePalette } from '../../hooks/usePalette';
import { DriverUnavailableDialog } from '../driver-workspace/DriverUnavailableDialog';

const categoryIcons: Record<(typeof categories)[number], IconName> = {
  Parcel: 'parcel',
  Restaurant: 'food',
  Shop: 'shop',
  Cargo: 'cargo',
};

export function ProfileScreen({ tab = false }: { tab?: boolean }) {
  const { state } = useAuth();
  if (state.status !== 'signedIn') return null;
  return (
    <ProfileContent key={state.sessionId} account={state.account} tab={tab} />
  );
}

function ProfileContent({
  account,
  tab,
}: {
  account: AccountProfile;
  tab: boolean;
}) {
  const { updateProfile, toggleAvailability } = useAuth();
  const palette = usePalette();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<ProfileChanges>(account);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [unavailableOpen, setUnavailableOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const save = useMutation({
    mutationFn: updateProfile,
    retry: false,
    onSuccess: () => {
      setEditing(false);
      setSaved(true);
    },
  });
  const availability = useMutation({
    mutationFn: (available: boolean) => toggleAvailability(available),
    retry: false,
    networkMode: 'always',
    onSuccess: () => setUnavailableOpen(false),
  });
  const busy = save.isPending || availability.isPending;
  const role = account.role.charAt(0).toUpperCase() + account.role.slice(1);
  const memberSince = new Date(account.createdAt).toLocaleDateString(
    undefined,
    { month: 'short', year: 'numeric' },
  );

  function edit() {
    setDraft(account);
    setErrors({});
    save.reset();
    setSaved(false);
    setEditing(true);
  }

  function submit() {
    const changes = cleanProfile(draft);
    const validation = profileErrors(changes);
    setErrors(validation);
    if (!Object.keys(validation).length && !busy && !locating)
      save.mutate(changes);
  }

  return (
    <Page avoidKeyboard>
      <Header title={editing ? 'Edit profile' : 'Profile'} back={!tab} />
      <PageScroll>
        <View className="gap-7 pb-2 pt-2">
          {editing ? (
            <View className="gap-2 px-1">
              <Text
                accessibilityRole="header"
                className="text-[27px] font-medium tracking-[-0.8px] text-foreground"
              >
                Your details, up to date.
              </Text>
              <Text className="text-[12px] leading-5 text-muted-foreground">
                Manage how we reach you and what you like to send.
              </Text>
            </View>
          ) : (
            <View className="overflow-hidden rounded-[26px] border border-primary/20 bg-secondary">
              <View className="flex-row items-center justify-between border-b border-primary/15 px-5 py-3">
                <Text className="text-[10px] font-medium tracking-[1.8px] text-primary">
                  RIDES ACCOUNT
                </Text>
                <Text className="text-[10px] text-muted-foreground">
                  Since {memberSince}
                </Text>
              </View>
              <View className="gap-4 p-5">
                <View className="flex-row items-center justify-between">
                  <View className="h-[64px] w-[64px] items-center justify-center rounded-[22px] bg-primary">
                    <Text className="text-[25px] font-medium text-primary-foreground">
                      {account.username.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Edit profile"
                    disabled={busy}
                    onPress={edit}
                    className="min-h-11 flex-row items-center gap-2 rounded-full border border-primary/30 px-4 active:opacity-60"
                  >
                    <Icon name="edit" size={15} color={palette.primary} />
                    <Text className="text-[12px] font-medium text-primary">
                      Edit profile
                    </Text>
                  </Pressable>
                </View>
                <View className="gap-2">
                  <Text
                    selectable
                    className="text-[22px] font-medium leading-[29px] tracking-[-0.6px] text-foreground"
                  >
                    {account.username}
                  </Text>
                  <Text
                    selectable
                    className="text-[12px] leading-5 text-muted-foreground"
                  >
                    {account.email}
                  </Text>
                </View>
                <View className="flex-row flex-wrap items-center gap-2">
                  <View className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5">
                    <Text className="text-[10px] font-medium text-primary">
                      {role}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1.5 rounded-full bg-background/50 px-3 py-1.5">
                    <View
                      className={`h-1.5 w-1.5 rounded-full ${account.isActive ? 'bg-success' : 'bg-muted-foreground'}`}
                    />
                    <Text className="text-[10px] text-foreground">
                      {account.isActive ? 'Active account' : 'Inactive account'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          )}
          {saved && (
            <View
              accessibilityLiveRegion="polite"
              className="flex-row items-center gap-2 rounded-2xl bg-success-muted px-4 py-3"
            >
              <Icon name="check" size={18} color={palette.success} />
              <Text className="flex-1 text-xs text-success">
                Your profile has been saved.
              </Text>
            </View>
          )}
          <ProfileSection
            title="Personal details"
            description={
              editing ? 'How we reach you about your deliveries.' : undefined
            }
          >
            {editing ? (
              <View className="gap-5 p-4">
                <Field
                  outlined
                  label="Username"
                  value={draft.username}
                  onChangeText={(username) => setDraft({ ...draft, username })}
                  error={errors.username}
                  maxLength={50}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!busy}
                />
                <Field
                  outlined
                  label="Email address"
                  value={draft.email}
                  onChangeText={(email) => setDraft({ ...draft, email })}
                  error={errors.email}
                  maxLength={255}
                  keyboardType="email-address"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!busy}
                />
                <Field
                  outlined
                  label="Phone number"
                  value={draft.phoneNumber}
                  onChangeText={(phoneNumber) =>
                    setDraft({ ...draft, phoneNumber })
                  }
                  error={errors.phoneNumber}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  editable={!busy}
                />
                <ProfileAddressField
                  value={draft.address ?? ''}
                  onChange={(address) =>
                    setDraft((previous) => ({ ...previous, address }))
                  }
                  disabled={busy}
                  onLocatingChange={setLocating}
                />
              </View>
            ) : (
              <>
                <ProfileDetail
                  icon="user"
                  label="Username"
                  value={account.username}
                />
                <ProfileDetail
                  icon="mail"
                  label="Email address"
                  value={account.email}
                />
                <ProfileDetail
                  icon="phone"
                  label="Phone number"
                  value={account.phoneNumber}
                />
                <ProfileDetail
                  icon="pin"
                  label="Address"
                  value={account.address || 'Not added yet'}
                />
                <ProfileDetail
                  icon="user"
                  label="Gender"
                  value={
                    account.gender
                      ? genderLabels[account.gender]
                      : 'Not provided'
                  }
                  last
                />
              </>
            )}
          </ProfileSection>
          {editing && (
            <ProfileSection
              title="About you"
              description="Choose how you would like to describe yourself."
            >
              <View className="gap-3 p-4">
                <Text className="text-xs font-medium text-foreground">
                  Gender
                </Text>
                <View className="flex-row flex-wrap justify-between gap-y-2">
                  {genders.map((gender) => (
                    <ProfileChoice
                      key={gender}
                      label={genderLabels[gender]}
                      selected={draft.gender === gender}
                      disabled={busy}
                      onPress={() => setDraft({ ...draft, gender })}
                    />
                  ))}
                </View>
              </View>
            </ProfileSection>
          )}
          <ProfileSection
            title="Delivery preferences"
            description={
              editing
                ? 'Select the services you use. You can choose more than one.'
                : 'The services you’re interested in.'
            }
          >
            <View className="p-4">
              {editing ? (
                <View className="flex-row flex-wrap justify-between gap-y-2">
                  {categories.map((category) => (
                    <ProfileChoice
                      key={category}
                      label={category}
                      icon={categoryIcons[category]}
                      multiple
                      selected={draft.categoryPreferences.includes(category)}
                      disabled={busy}
                      onPress={() =>
                        setDraft({
                          ...draft,
                          categoryPreferences:
                            draft.categoryPreferences.includes(category)
                              ? draft.categoryPreferences.filter(
                                  (entry) => entry !== category,
                                )
                              : [...draft.categoryPreferences, category],
                        })
                      }
                    />
                  ))}
                </View>
              ) : account.categoryPreferences.length ? (
                <View className="flex-row flex-wrap gap-2">
                  {account.categoryPreferences.map((category) => (
                    <View
                      key={category}
                      className="min-h-10 flex-row items-center gap-2 rounded-xl bg-secondary px-3 py-2"
                    >
                      <Icon
                        name={categoryIcons[category]}
                        size={18}
                        color={palette.primary}
                      />
                      <Text className="text-xs font-medium text-primary">
                        {category}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <View className="flex-row items-center gap-3 py-1">
                  <Icon
                    name="parcel"
                    size={24}
                    color={palette['muted-foreground']}
                  />
                  <View className="flex-1 gap-1">
                    <Text className="text-xs text-foreground">
                      No preferences yet
                    </Text>
                    <Text className="text-[11px] leading-[18px] text-muted-foreground">
                      Edit your profile to add your favorite services.
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </ProfileSection>
          {editing && save.isError && (
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {save.error.message}
            </Text>
          )}
          {!editing && (
            <>
              {account.role === 'driver' && (
                <ProfileSection title="Driver availability">
                  <View className="gap-4 p-4">
                    <View className="flex-row items-center gap-3">
                      <View
                        className={`h-2.5 w-2.5 rounded-full ${account.isAvailable ? 'bg-success' : 'bg-muted-foreground'}`}
                      />
                      <View className="flex-1 gap-1">
                        <Text className="text-sm font-medium text-foreground">
                          {account.isAvailable
                            ? 'You’re available'
                            : 'You’re unavailable'}
                        </Text>
                        <Text className="text-xs leading-5 text-muted-foreground">
                          {account.isAvailable
                            ? 'Ready to receive delivery requests.'
                            : 'Go available when you’re ready to deliver.'}
                        </Text>
                      </View>
                    </View>
                    {availability.isError && (
                      <Text
                        accessibilityRole="alert"
                        className="text-sm text-destructive"
                      >
                        {availability.error.message}
                      </Text>
                    )}
                    <Button
                      label={
                        account.isAvailable ? 'Go unavailable' : 'Go available'
                      }
                      secondary
                      loading={availability.isPending}
                      disabled={save.isPending}
                      onPress={() => {
                        availability.reset();
                        if (account.isAvailable) setUnavailableOpen(true);
                        else availability.mutate(true);
                      }}
                      icon={null}
                    />
                  </View>
                </ProfileSection>
              )}
              <ProfileSection title="Account & security">
                <ProfileAction
                  label="Change password"
                  description="Keep your account secure"
                  icon="shield"
                  disabled={busy}
                  onPress={() => router.push('/change-password')}
                />
                <View className="mx-4 h-px bg-border" />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Account details"
                  accessibilityState={{ expanded }}
                  aria-expanded={expanded}
                  onPress={() => setExpanded(!expanded)}
                  className="min-h-[76px] flex-row items-center gap-3 px-4 py-4 active:opacity-60"
                >
                  <View className="h-10 w-10 items-center justify-center rounded-[14px] bg-secondary">
                    <Icon name="user" size={20} color={palette.primary} />
                  </View>
                  <View className="flex-1 gap-1">
                    <Text className="text-[13px] font-medium text-foreground">
                      Account details
                    </Text>
                    <Text className="text-[11px] text-muted-foreground">
                      Membership, dates, and account ID
                    </Text>
                  </View>
                  <View
                    style={{
                      transform: [{ rotate: expanded ? '90deg' : '0deg' }],
                    }}
                  >
                    <Icon
                      name="chevron"
                      size={17}
                      color={palette['muted-foreground']}
                    />
                  </View>
                </Pressable>
                {expanded && (
                  <View className="border-t border-border bg-background/40">
                    <ProfileDetail label="Account type" value={role} />
                    <ProfileDetail
                      label="Account status"
                      value={account.isActive ? 'Active' : 'Inactive'}
                    />
                    <ProfileDetail
                      label="Member since"
                      value={accountDate(account.createdAt)}
                    />
                    <ProfileDetail
                      label="Last updated"
                      value={accountDate(account.updatedAt)}
                    />
                    <ProfileDetail label="Account ID" value={account.id} last />
                  </View>
                )}
                <View className="mx-4 h-px bg-border" />
                <ProfileAction
                  label="Log out"
                  description="Sign out on this device"
                  icon="logout"
                  destructive
                  disabled={busy}
                  onPress={() => {
                    Keyboard.dismiss();
                    setLogoutOpen(true);
                  }}
                />
              </ProfileSection>
            </>
          )}
        </View>
      </PageScroll>
      {editing && (
        <Footer>
          <View className="flex-row items-center gap-3">
            <View className="flex-[0.7]">
              <Button
                label="Cancel"
                secondary
                disabled={busy}
                onPress={() => setEditing(false)}
                icon={null}
              />
            </View>
            <View className="flex-1">
              <Button
                label="Save changes"
                loading={save.isPending}
                disabled={availability.isPending || locating}
                onPress={submit}
                icon={null}
              />
            </View>
          </View>
        </Footer>
      )}
      {logoutOpen && <LogoutDialog onClose={() => setLogoutOpen(false)} />}
      {unavailableOpen && (
        <DriverUnavailableDialog
          busy={availability.isPending}
          error={availability.error?.message}
          onClose={() => setUnavailableOpen(false)}
          onConfirm={() => availability.mutateAsync(false)}
        />
      )}
    </Page>
  );
}
