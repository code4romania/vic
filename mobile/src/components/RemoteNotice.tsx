import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@ui-kitten/components';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ALLOW_FONT_SCALLING } from '../common/constants/constants';
import { APP_VERSION } from '../services/api';
import useStore from '../store/store';

// A message for every user of the 1.x app, edited without a build or a backend deploy: the app reads
// notice.json from the `mobile-notice` branch of the repository at launch and when it comes back to
// the foreground. No file, a network error or an empty message: nothing is shown.
//
// notice.json:
//   id           changes with every new message (a dismissed message stays hidden for that id)
//   title, message, button: { "ro": "...", "en": "..." }
//   url          optional, defaults to the store page of the app
//   dismissible  optional, default true
//   showBelow    optional: only apps below this version see the message
//   blockBelow   optional: apps below this version get the Update required screen
export const NOTICE_URL =
  'https://raw.githubusercontent.com/code4romania/vic/mobile-notice/notice.json';

const STORE_URL = Platform.select({
  ios: 'https://apps.apple.com/ro/app/vic/id6474194051',
  default: 'https://play.google.com/store/apps/details?id=org.commitglobal.vic',
});

const DISMISSED_KEY = 'vic.notice.dismissed';
const REFRESH_MS = 30 * 60 * 1000;

type Localized = { ro?: string; en?: string };

interface Notice {
  id?: string;
  title?: Localized;
  message?: Localized;
  button?: Localized;
  url?: string;
  dismissible?: boolean;
  showBelow?: string;
  blockBelow?: string;
}

// 1.0.21 < 2.0.0; anything that does not parse counts as 0.
export const isBelow = (version: string, limit: string): boolean => {
  const a = version.split('.').map((p) => parseInt(p, 10) || 0);
  const b = limit.split('.').map((p) => parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) {
      return x < y;
    }
  }
  return false;
};

const fetchNotice = async (): Promise<Notice | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${NOTICE_URL}?t=${Date.now()}`, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as Notice;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// Wraps the app: the banner sits on top and takes the top safe area, so the screens below it must not
// add that inset a second time. Without a message the children render as they always did.
const RemoteNotice = ({ children }: { children: React.ReactNode }) => {
  const { t, i18n } = useTranslation('remote_notice');
  const insets = useSafeAreaInsets();
  const setUpdateRequired = useStore((state) => state.setUpdateRequired);
  const [notice, setNotice] = useState<Notice | null>(null);
  const lastFetch = useRef(0);

  const load = useCallback(async () => {
    if (Date.now() - lastFetch.current < REFRESH_MS) {
      return;
    }
    lastFetch.current = Date.now();
    const next = await fetchNotice();
    if (!next) {
      return;
    }
    if (next.blockBelow && isBelow(APP_VERSION, next.blockBelow)) {
      setUpdateRequired(true);
    }
    if (next.showBelow && !isBelow(APP_VERSION, next.showBelow)) {
      setNotice(null);
      return;
    }
    const dismissed = await AsyncStorage.getItem(DISMISSED_KEY).catch(() => null);
    setNotice(next.id && dismissed === next.id ? null : next);
  }, [setUpdateRequired]);

  useEffect(() => {
    load();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        load();
      }
    });
    return () => subscription.remove();
  }, [load]);

  const pick = (text?: Localized) =>
    (i18n.language?.startsWith('en') ? text?.en || text?.ro : text?.ro || text?.en) || '';

  const message = pick(notice?.message);
  if (!notice || !message) {
    return <>{children}</>;
  }

  const onOpen = () => {
    Linking.openURL(notice.url || STORE_URL).catch(() => undefined);
  };

  const onDismiss = () => {
    if (notice.id) {
      AsyncStorage.setItem(DISMISSED_KEY, notice.id).catch(() => undefined);
    }
    setNotice(null);
  };

  const title = pick(notice.title);

  return (
    <>
      <View style={[styles.banner, { paddingTop: insets.top + 12 }]} accessibilityRole="alert">
        <View style={styles.texts}>
          {!!title && (
            <Text allowFontScaling={ALLOW_FONT_SCALLING} style={styles.title} category="s1">
              {title}
            </Text>
          )}
          <Text allowFontScaling={ALLOW_FONT_SCALLING} style={styles.message} category="p2">
            {message}
          </Text>
        </View>
        <Pressable onPress={onOpen} accessibilityRole="button" style={styles.button}>
          <Text allowFontScaling={ALLOW_FONT_SCALLING} style={styles.buttonText} category="s2">
            {pick(notice.button) || `${t('update')}`}
          </Text>
        </Pressable>
        {notice.dismissible !== false && (
          <Pressable onPress={onDismiss} accessibilityRole="button" style={styles.dismiss}>
            <Text allowFontScaling={ALLOW_FONT_SCALLING} style={styles.dismissText} category="p2">
              {`${t('dismiss')}`}
            </Text>
          </Pressable>
        )}
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </>
  );
};

export default RemoteNotice;

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#280056',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  texts: { gap: 2 },
  title: { color: '#FFFFFF', textAlign: 'center' },
  message: { color: '#E5E7EB', textAlign: 'center' },
  button: {
    backgroundColor: '#FBBF24',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonText: { color: '#1F2937', fontFamily: 'roboto-bold', fontSize: 16, lineHeight: 20 },
  dismiss: { alignItems: 'center', paddingVertical: 4 },
  dismissText: { color: '#E5E7EB', textDecorationLine: 'underline' },
});
