import React, { useRef, useState } from 'react';
import { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import PageLayout from '../layouts/PageLayout';
import FormLayout from '../layouts/FormLayout';
import { useTranslation } from 'react-i18next';
import { Controller, useForm } from 'react-hook-form';
import * as Linking from 'expo-linking';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Checkbox } from '../components/ui/Checkbox';
import { AppText } from '../design/components/Text';
import { Button } from '../design/components/Button';
import { enter } from '../design/motion';
import { palette } from '../design/tokens';
import * as yup from 'yup';
import { useCreateUserProfileMutation } from '../services/user/user.service';
import FormInput from '../components/FormInput';
import FormSelect from '../components/FormSelect';
import { Sex } from '../common/enums/sex.enum';
import { getSexOptions } from '../common/constants/sex-options';
import FormDatePicker from '../components/FormDatePicker';
import {
  BIRTHDAY_INITIAL_VISIBLE,
  BIRTHDAY_MIN,
  birthdayMax,
  birthdayToApi,
} from '../common/utils/birthday';
import { yupResolver } from '@hookform/resolvers/yup';
import i18n from '../common/config/i18n';
import CountySelect from '../containers/CountySelect';
import CitySelect from '../containers/CitySelect';
import { Toast } from 'react-native-toast-message/lib/src/Toast';
import { InternalErrors } from '../common/errors/internal-errors.class';
import { CONSTANTS, REGEX } from '../common/constants/constants';
import { renderPhoneNumberPrefix } from '../components/InputPrefixes';
import { normalizePhoneNumber } from '../common/utils/phone';
import { usePaddingTop } from '../hooks/usePaddingTop';
import { displayTitle } from '../layouts/displayTitle';
import { useRevalidateOnLanguageChange } from '../hooks/useRevalidateOnLanguageChange';
import { useAuth } from '../hooks/useAuth';
import { USER_ERRORS } from '../common/errors/entities/user.errors';

export type UserFormTypes = {
  firstName: string;
  lastName: string;
  countyId: number;
  phone?: string;
  cityId: number;
  birthday: Date;
  sex: Sex;
  acceptTerms: boolean;
};

const openLink = (url?: string) => {
  if (url) {
    Linking.openURL(url).catch(() => undefined);
  }
};

const schema = yup.object({
  firstName: yup
    .string()
    .required(() => i18n.t('register:create_user.form.first_name.required'))
    .min(2, () => i18n.t('register:create_user.form.first_name.min', { value: '2' }))
    .max(50, () =>
      i18n.t('register:create_user.form.first_name.max', {
        value: '50',
      }),
    ),
  // Optional since VIC 2.0
  phone: yup
    .string()
    .transform((value) => (value ? value : undefined))
    .matches(REGEX.NUMBERS_ONLY, () => i18n.t('register:create_account.form.phone.pattern'))
    .length(9, () => i18n.t('register:create_account.form.phone.length', { number: 10 })),
  // Mandatory since VIC 2.0 (replaces the ID card data)
  birthday: yup
    .date()
    .typeError(() => i18n.t('register:create_user.form.birthday.required'))
    .required(() => i18n.t('register:create_user.form.birthday.required')),
  lastName: yup
    .string()
    .required(() => i18n.t('register:create_user.form.last_name.required'))
    .min(2, () => i18n.t('register:create_user.form.last_name.min', { value: '2' }))
    .max(50, () =>
      i18n.t('register:create_user.form.last_name.max', {
        value: '50',
      }),
    ),
  // the account is created here: the terms and the privacy policy are accepted explicitly
  acceptTerms: yup
    .boolean()
    .oneOf([true], () => i18n.t('register:create_account.form.terms.required'))
    .required(() => i18n.t('register:create_account.form.terms.required')),
});

const CreateUser = ({ navigation }: any) => {
  const { t } = useTranslation('register');
  const paddingTop = usePaddingTop();
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const reduced = useReducedMotion();
  const { logout } = useAuth();

  // This screen lives in the signed-out stack (Login opens it when the login has no profile), so
  // ending the session changes no route by itself: go back to the first screen explicitly.
  const [leaving, setLeaving] = useState(false);
  const onLogout = async () => {
    setLeaving(true);
    try {
      await logout();
    } finally {
      navigation.reset({ index: 0, routes: [{ name: 'landing' }] });
    }
  };

  const { mutate: createUserProfile, isLoading } = useCreateUserProfileMutation();

  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
    trigger,
  } = useForm<UserFormTypes>({
    mode: 'onSubmit',
    reValidateMode: 'onChange',
    resolver: yupResolver(schema as any),
    defaultValues: { acceptTerms: false },
  });
  useRevalidateOnLanguageChange(trigger, errors);

  const watchCountyId = watch('countyId');

  // acceptTerms only gates the form; the backend records the account creation itself
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onSubmit = ({ cityId, phone, acceptTerms, ...userPayload }: UserFormTypes) => {
    // The email is the login's: the backend takes it from the session.
    createUserProfile(
      {
        ...userPayload,
        birthday: birthdayToApi(userPayload.birthday),
        locationId: cityId,
        phone: phone?.trim() ? `${CONSTANTS.PHONE_PREFIX}${phone.trim()}` : undefined,
      },
      {
        onError: (error: any) => {
          const code = error.response?.data.code_error;
          // USER_003 here: the phone belongs to a profile from another login. The volunteer
          // already has an account and signed in with a different email; say how to reach it.
          Toast.show({
            type: 'error',
            text1:
              code === USER_ERRORS.USER_003
                ? `${t('create_user.existing_account.error')}`
                : `${InternalErrors.USER_ERRORS.getError(code)}`,
          });
        },
      },
    );
  };

  return (
    <PageLayout
      title={t('title')}
      onBackButtonPress={navigation.goBack}
      actionsOptions={{
        primaryActionLabel: t('general:continue'),
        onPrimaryActionButtonClick: handleSubmit(onSubmit, (invalidFields) => {
          if (invalidFields.acceptTerms) {
            scrollRef.current?.scrollToEnd({ animated: true });
          }
        }),
        loading: isLoading,
      }}
      headerStyle={{ paddingTop }}
    >
      <FormLayout scrollRef={scrollRef}>
        <View style={styles.content}>
          <Animated.View style={styles.intro} entering={enter(0, reduced)}>
            <AppText variant="largeTitle" style={styles.heading} accessibilityRole="header">
              {t('create_user.heading')}
            </AppText>
            <AppText color={palette.ink2}>{t('create_user.paragraph')}</AppText>
          </Animated.View>
          {/* A volunteer from before VIC 2.0 who signed in with another email lands here with an
              empty account: the way back to the login screen. */}
          <View style={styles.existing}>
            <AppText variant="bodyStrong">{t('create_user.existing_account.title')}</AppText>
            <AppText color={palette.ink2}>{t('create_user.existing_account.description')}</AppText>
            <Button
              label={t('create_user.existing_account.action')}
              variant="outline"
              size="M"
              onPress={onLogout}
              loading={leaving}
              disabled={isLoading}
              style={styles.existingAction}
              testID="create-user-logout"
            />
          </View>
          <FormInput
            control={control as any}
            placeholder={t('create_user.form.first_name.placeholder')}
            label={t('create_user.form.first_name.label')}
            name="firstName"
            disabled={isLoading}
            error={errors.firstName}
            required={true}
          />
          <FormInput
            control={control as any}
            placeholder={t('create_user.form.last_name.placeholder')}
            label={t('create_user.form.last_name.label')}
            name="lastName"
            error={errors.lastName}
            disabled={isLoading}
            required={true}
          />
          <FormInput
            control={control as any}
            name="phone"
            label={t('create_account.form.phone.label')}
            placeholder={t('create_account.form.phone.placeholder')}
            error={errors.phone}
            disabled={isLoading}
            keyboardType="phone-pad"
            maxLength={10}
            normalizeText={normalizePhoneNumber}
            accessoryLeft={renderPhoneNumberPrefix}
          />
          <CountySelect
            control={control as any}
            name="countyId"
            label={t('create_user.form.county.label')}
            error={errors.countyId}
            disabled={isLoading}
            placeholder={t('general:select')}
          />
          <CitySelect
            control={control as any}
            name="cityId"
            label={t('create_user.form.city.label')}
            error={errors.cityId}
            disabled={isLoading}
            placeholder={t('general:select')}
            countyId={watchCountyId}
          />
          <FormDatePicker
            control={control as any}
            placeholder={t('general:select')}
            label={t('create_user.form.birthday.label')}
            min={BIRTHDAY_MIN}
            max={birthdayMax()}
            initialVisibleDate={BIRTHDAY_INITIAL_VISIBLE}
            startView="year"
            disabled={isLoading}
            name="birthday"
            error={errors.birthday}
            required={true}
          />
          <FormSelect
            control={control as any}
            name="sex"
            label={t('general:sex_label')}
            error={errors.sex}
            disabled={isLoading}
            placeholder={t('general:select')}
            options={getSexOptions()}
            // four options: in the sheet, never unfolded under the sticky „Salvează” bar
            inlineMax={2}
          />
          <Controller
            control={control}
            name="acceptTerms"
            render={({ field: { value, onChange } }) => (
              <View style={styles.terms}>
                <Checkbox
                  checked={!!value}
                  onChange={onChange}
                  disabled={isLoading}
                  error={errors.acceptTerms?.message}
                  accessibilityLabel={`${t('create_account.form.terms.accessibility')}`}
                  testID="create-user-terms"
                >
                  <AppText>
                    {t('create_account.form.terms.agree')}
                    <AppText
                      variant="bodyStrong"
                      style={styles.link}
                      accessibilityRole="link"
                      onPress={() => openLink(process.env.EXPO_PUBLIC_TERMS_AND_CONDITIONS_LINK)}
                      testID="create-user-terms-link"
                    >
                      {t('create_account.form.terms.conditions')}
                    </AppText>
                    {` ${t('create_account.form.terms.and')}`}
                    <AppText
                      variant="bodyStrong"
                      style={styles.link}
                      accessibilityRole="link"
                      onPress={() => openLink(process.env.EXPO_PUBLIC_PRIVACY_POLICY_LINK)}
                      testID="create-user-privacy-link"
                    >
                      {t('create_account.form.terms.privacy_policy')}
                    </AppText>
                    {t('create_account.form.terms.application')}
                  </AppText>
                </Checkbox>
              </View>
            )}
          />
        </View>
      </FormLayout>
    </PageLayout>
  );
};

export default CreateUser;

const styles = StyleSheet.create((theme) => ({
  content: { gap: 18 },
  intro: { gap: theme.space.s, paddingTop: theme.space.xxs, paddingBottom: theme.space.xxs },
  heading: displayTitle(36),
  // the consent sits on a white card so it reads as one block
  terms: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.control,
    paddingVertical: theme.space.xs,
    paddingHorizontal: theme.space.m,
  },
  link: { textDecorationLine: 'underline' },
  existing: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.control,
    padding: theme.space.m,
    gap: theme.space.xs,
  },
  existingAction: { alignSelf: 'flex-start', marginTop: theme.space.xs },
}));
