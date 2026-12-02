import React, { useEffect, useRef, useState } from 'react';
import { AppState, RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Linking from 'expo-linking';
import { format } from 'date-fns';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import {
  useOrganizationQuery,
  useRejoinOrganizationMutation,
} from '../services/organization/organization.service';
import { useCancelAccessRequestMutation } from '../services/access-request/access-request.service';
import { OrganizatinVolunteerStatus } from '../common/enums/organization-volunteer-status.enum';
import { InternalErrors } from '../common/errors/internal-errors.class';
import { colors, fonts, radius, spacing, StatusTone } from '../common/theme/tokens';
import { useOrganization } from '../store/organization/organization.selector';
import { useUserProfile } from '../store/profile/profile.selector';
import { useFocusedStatusBarStyle } from '../hooks/useFocusedStatusBarStyle';
import { TAB_ROUTES } from '../routes/tab-routes';
import OrganizationSkeleton from '../components/skeleton/organization-skeleton';
import { EventCard } from '../components/events/EventCard';
import { Avatar, Enter, Group, Sheet, VButton, VText } from '../components/ui';
import { CollapsingHeader, useCollapsingHeader } from '../components/ui/CollapsingHeader';
import { Group as RowGroup, ListRow } from '../design/components';
import { GlobeIcon, LogOutIcon, MailIcon, PhoneIcon, PinIcon } from '../design/icons';

type Banner = { tone: StatusTone; text: string };

// the expanded header's height before it is measured (one-line name)
const HEADER_ESTIMATE = 160;

/**
 * VIC 2.0 organization page (canvas board "Organizație"): navy header with the logo, the name and
 * how many volunteers it has, the description, contact details and open events. The bottom bar
 * follows the volunteer's status: "Am un cod" + "Vreau să ajut", a pending request that can be
 * withdrawn, a member who can see the events, or a former volunteer who can ask to rejoin.
 */
const OrganizationProfile = ({ navigation, route }: any) => {
  const { t } = useTranslation('organization_profile');
  const insets = useSafeAreaInsets();
  // the white Code for Romania band sits under the status bar: dark icons
  useFocusedStatusBarStyle('dark');
  const { userProfile } = useUserProfile();
  const { organization } = useOrganization();
  const { scrollY, onScroll, headerHeight, setHeaderHeight } = useCollapsingHeader();
  const birthdaySheet = useRef<BottomSheetModal>(null);
  const cancelSheet = useRef<BottomSheetModal>(null);

  const {
    isFetching: isFetchingOrganization,
    error: getOrganizationError,
    refetch: refetchOrganization,
  } = useOrganizationQuery(route.params.organizationId);
  const [pulling, setPulling] = useState(false);
  const onPullToRefresh = () => {
    setPulling(true);
    refetchOrganization().finally(() => setPulling(false));
  };

  // A push (approved, rejected, archived) that lands while the app is in the background is not
  // seen by the app: when the volunteer comes back, the status shown here may be old (#691).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refetchOrganization();
      }
    });
    return () => subscription.remove();
  }, [refetchOrganization]);
  const { isLoading: isCancelingAccessRequest, mutate: cancelAccessRequest } =
    useCancelAccessRequestMutation();
  const { isLoading: isRejoiningOrganization, mutate: rejoinOrganization } =
    useRejoinOrganizationMutation();

  useEffect(() => {
    if (getOrganizationError) {
      Toast.show({
        type: 'error',
        text1: `${InternalErrors.ORGANIZATION_ERRORS.getError(
          (getOrganizationError as any).response?.data.code_error,
        )}`,
      });
      navigation.goBack();
    }
  }, [getOrganizationError, navigation]);

  const status = organization?.organizationVolunteerStatus;
  const loaded = !!organization && organization.id === route.params.organizationId;
  const busy = isFetchingOrganization || isCancelingAccessRequest || isRejoiningOrganization;

  // a volunteer needs a date of birth to join (VIC 2.0, no ID card data)
  const goJoin = (screen: 'join-organization' | 'join-by-access-code') => {
    if (!userProfile?.birthday) {
      birthdaySheet.current?.present();
      return;
    }
    navigation.navigate(screen, {
      organizationId: organization?.id,
      logo: organization?.logo,
      name: organization?.name,
    });
  };

  const onCancelAccessRequest = () => {
    cancelSheet.current?.dismiss();
    if (organization) {
      cancelAccessRequest(
        { organizationId: organization.id },
        {
          onError: (error: any) =>
            Toast.show({
              type: 'error',
              text1: `${InternalErrors.ACCESS_CODE_ERRORS.getError(
                error.response?.data.code_error,
              )}`,
            }),
        },
      );
    }
  };

  const onRejoin = () => {
    if (organization) {
      rejoinOrganization(
        { volunteerId: organization.volunteer.id },
        {
          onSuccess: () => Toast.show({ type: 'success', text1: `${t('rejoin_requested')}` }),
          onError: (error: any) =>
            Toast.show({
              type: 'error',
              text1: `${InternalErrors.ORGANIZATION_ERRORS.getError(
                error.response?.data.code_error,
              )}`,
            }),
        },
      );
    }
  };

  const banner = (): Banner | null => {
    switch (status) {
      case OrganizatinVolunteerStatus.ACCESS_REQUEST_PENDING:
        return { tone: 'wait', text: `${t('disclaimer.access_request_pending')}` };
      case OrganizatinVolunteerStatus.ARCHIVED_VOLUNTEER:
        return { tone: 'wait', text: `${t('disclaimer.volunteer_archived')}` };
      case OrganizatinVolunteerStatus.INACTIVE_VOLUNTEER:
        return { tone: 'wait', text: `${t('disclaimer.volunteer_inactive')}` };
      case OrganizatinVolunteerStatus.CANDIDATE_VOLUNTEER:
        return { tone: 'wait', text: `${t('disclaimer.volunteer_candidate')}` };
      case OrganizatinVolunteerStatus.BLOCKED_VOLUNTEER:
        return { tone: 'no', text: `${t('disclaimer.volunteer_blocked')}` };
      default:
        return null;
    }
  };

  const renderBar = () => {
    if (!organization) {
      return null;
    }
    switch (status) {
      case OrganizatinVolunteerStatus.ACCESS_REQUEST_PENDING:
        return (
          <>
            <View style={styles.barText}>
              <VText variant="h3" style={styles.barTitle}>
                {t('bar.pending')}
              </VText>
              <VText variant="cap">{t('bar.pending_hint')}</VText>
            </View>
            <VButton
              variant="outline"
              label={`${t('bar.withdraw')}`}
              onPress={() => cancelSheet.current?.present()}
              loading={busy}
              testID="organization-withdraw"
            />
          </>
        );
      case OrganizatinVolunteerStatus.ACTIVE_VOLUNTEER:
        return (
          <>
            {/* two lines like the pending state: status on top, since when underneath */}
            <View style={styles.barText} testID="organization-member">
              <VText variant="h3" style={styles.barTitle} color={colors.status.ok.bg}>
                {t('bar.member')}
              </VText>
              <VText variant="cap">
                {t('bar.member_since', {
                  date: format(new Date(organization.volunteer.createdOn), 'dd.MM.yyyy'),
                })}
              </VText>
            </View>
            <VButton
              variant="navy"
              label={`${t('bar.see_events')}`}
              onPress={() =>
                navigation.navigate(TAB_ROUTES.EVENTS, { organizationId: organization.id })
              }
              testID="organization-events"
            />
          </>
        );
      case OrganizatinVolunteerStatus.ARCHIVED_VOLUNTEER:
        return (
          <VButton
            label={`${t('rejoin')}`}
            onPress={onRejoin}
            loading={busy}
            style={styles.fill}
            testID="organization-rejoin"
          />
        );
      case OrganizatinVolunteerStatus.INACTIVE_VOLUNTEER:
      case OrganizatinVolunteerStatus.BLOCKED_VOLUNTEER:
      case OrganizatinVolunteerStatus.CANDIDATE_VOLUNTEER:
        // they can only look at the organization
        return null;
      default:
        return (
          <>
            <VText
              variant="label"
              style={[styles.barText, styles.link]}
              onPress={() => goJoin('join-by-access-code')}
              accessibilityRole="button"
              testID="organization-code"
            >
              {t('bar.have_code')}
            </VText>
            <VButton
              label={`${t('bar.join')}`}
              onPress={() => goJoin('join-organization')}
              loading={busy}
              testID="organization-join"
            />
          </>
        );
    }
  };

  const bar = loaded ? renderBar() : null;
  const statusBanner = loaded ? banner() : null;

  return (
    <View style={styles.screen}>
      <Animated.ScrollView
        testID="organization-scroll"
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingTop: headerHeight || insets.top + HEADER_ESTIMATE,
          paddingBottom: insets.bottom + (bar ? 120 : 40),
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={onPullToRefresh}
            tintColor={colors.white}
            progressViewOffset={headerHeight || insets.top + HEADER_ESTIMATE}
          />
        }
      >
        {!loaded && isFetchingOrganization && (
          <View style={styles.body}>
            <OrganizationSkeleton />
          </View>
        )}

        {loaded && (
          <View style={styles.body}>
            {statusBanner && (
              <Enter
                index={1}
                style={[
                  styles.banner,
                  { backgroundColor: colors.status[statusBanner.tone].bg },
                  // pending reads as the "wait" chip: white with a navy outline
                  statusBanner.tone === 'wait' && styles.bannerWait,
                ]}
              >
                <VText variant="label" color={colors.status[statusBanner.tone].fg}>
                  {statusBanner.text}
                </VText>
              </Enter>
            )}

            {!!organization.description && (
              <Enter index={1} style={styles.section}>
                <VText variant="h2">{t('about')}</VText>
                <VText variant="body" style={styles.paragraph}>
                  {organization.description}
                </VText>
              </Enter>
            )}

            <Enter index={2} style={styles.section}>
              <RowGroup>
                {!!organization.address && (
                  <ListRow
                    icon={PinIcon}
                    title={organization.address}
                    onPress={() =>
                      Linking.openURL(
                        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          organization.address as string,
                        )}`,
                      ).catch(() => undefined)
                    }
                  />
                )}
                {!!organization.website && (
                  <ListRow
                    icon={GlobeIcon}
                    title={organization.website.replace(/^https?:\/\//, '')}
                    onPress={() =>
                      Linking.openURL(
                        /^https?:\/\//.test(organization.website as string)
                          ? (organization.website as string)
                          : `https://${organization.website}`,
                      ).catch(() => undefined)
                    }
                  />
                )}
                {!!organization.email && (
                  <ListRow
                    icon={MailIcon}
                    title={organization.email}
                    subtitle={`${t('email')}`}
                    onPress={() =>
                      Linking.openURL(`mailto:${organization.email}`).catch(() => undefined)
                    }
                  />
                )}
                {!!organization.phone && (
                  <ListRow
                    icon={PhoneIcon}
                    title={organization.phone}
                    subtitle={`${t('phone')}`}
                    onPress={() =>
                      Linking.openURL(`tel:${organization.phone}`).catch(() => undefined)
                    }
                  />
                )}
              </RowGroup>
            </Enter>

            <Enter index={3} style={styles.section}>
              <VText variant="h2">{t('events')}</VText>
              {!organization.events?.length ? (
                <VText variant="sub">{t('no_events')}</VText>
              ) : (
                <Group>
                  {organization.events.map((event, index, all) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      onPress={(eventId) => navigation.navigate('event', { eventId })}
                      divider={index < all.length - 1}
                    />
                  ))}
                </Group>
              )}
            </Enter>

            {status === OrganizatinVolunteerStatus.ACTIVE_VOLUNTEER && (
              <Enter index={4}>
                <RowGroup>
                  <ListRow
                    icon={LogOutIcon}
                    title={`${t('leave')}`}
                    danger
                    trailing={null}
                    onPress={() =>
                      organization &&
                      navigation.navigate('leave-organization', {
                        volunteerId: organization.volunteer.id,
                        name: organization.name,
                        logo: organization.logo,
                      })
                    }
                    testID="organization-leave"
                  />
                </RowGroup>
              </Enter>
            )}
          </View>
        )}
      </Animated.ScrollView>
      <CollapsingHeader
        testID="organization-bar-top"
        scrollY={scrollY}
        title={loaded ? organization.name : ''}
        subtitle={
          loaded ? `${t('volunteers', { count: organization.numberOfVolunteers })}` : undefined
        }
        trailing={
          loaded ? (
            <Avatar
              name={organization.name}
              uri={organization.logo}
              size={60}
              shape="rounded"
              onCanvas
            />
          ) : undefined
        }
        compactTrailing={
          loaded ? (
            <Avatar
              name={organization.name}
              uri={organization.logo}
              size={32}
              shape="rounded"
              onCanvas
            />
          ) : undefined
        }
        onBack={navigation.goBack}
        backTestID="organization-back"
        backLabel={`${t('general:back')}`}
        onExpandedHeight={setHeaderHeight}
      />

      {bar && (
        <View
          style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
          testID="organization-bar"
        >
          {bar}
        </View>
      )}

      <Sheet
        ref={birthdaySheet}
        title={`${t('modal.birthday_missing.heading')}`}
        subtitle={`${t('modal.birthday_missing.paragraph')}`}
        testID="organization-birthday-sheet"
      >
        <VButton
          label={`${t('modal.birthday_missing.action_label')}`}
          onPress={() => {
            birthdaySheet.current?.dismiss();
            navigation.navigate('account-data');
          }}
        />
        <VButton
          variant="soft"
          label={`${t('general:back')}`}
          onPress={() => birthdaySheet.current?.dismiss()}
        />
      </Sheet>

      <Sheet
        ref={cancelSheet}
        title={`${t('modal.confirm_cancel_request.heading')}`}
        subtitle={`${t('modal.confirm_cancel_request.paragraph')}`}
        testID="organization-cancel-sheet"
      >
        <VButton
          variant="danger"
          label={`${t('modal.confirm_cancel_request.action_label')}`}
          onPress={onCancelAccessRequest}
          testID="organization-cancel-confirm"
        />
        <VButton
          variant="soft"
          label={`${t('general:back')}`}
          onPress={() => cancelSheet.current?.dismiss()}
        />
      </Sheet>
    </View>
  );
};

export default OrganizationProfile;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  body: { paddingHorizontal: spacing.gutter, paddingTop: spacing.gutter, gap: 20 },
  banner: { borderRadius: radius.button, padding: 14 },
  bannerWait: { borderWidth: 2, borderColor: colors.navy },
  section: { gap: 10 },
  paragraph: { lineHeight: 23 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    // solid: the events list must not show through the bar
    backgroundColor: colors.white,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 12,
    paddingHorizontal: spacing.gutter,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  barText: { flex: 1 },
  barTitle: { fontSize: 15 },
  link: { fontFamily: fonts.bold, textDecorationLine: 'underline' },
  fill: { flex: 1 },
});
