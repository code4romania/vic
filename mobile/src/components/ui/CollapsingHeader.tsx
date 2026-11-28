// Navy header of a detail screen (organization, event), „Îndrăzneț”: the back button alone on its
// row, 20 under the band, then the title with its subtitle on the left and a tile (logo, date card)
// on the right, 18 apart. It is pinned and collapses as the content scrolls, like an iOS large
// title: the title row and the extra content (chips) fade out, a 17pt one-line title with an
// ellipsis fades in next to the back button (with a small tile on the right), and the header's
// height follows so the content stays right under it. The back button never moves. Reduce Motion:
// no movement, the two states swap with a short fade.
import React, { ReactNode, useState } from 'react';
import {
  LayoutChangeEvent,
  StyleProp,
  Text,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native-unistyles';
import { fitTitleSize } from '../../common/utils/title-fit';
import { duration } from '../../design/motion';
import { fontScaleCap, hit, palette, space } from '../../design/tokens';
import { BackButton } from './ScreenChrome';

/** Height of the collapsed bar under the band: the back button at 20, 10 under it. */
export const COLLAPSED_HEADER_HEIGHT = space.top + hit.min + space.s;
/** The large title is at most this size, then shrinks until its longest word fits (fitTitleSize). */
const LARGE_TITLE_MAX = 28;
/** Navy under the last line of the expanded header (the 24 radius eats into it). */
const CONTENT_BOTTOM = space.section;

/** Scroll position and handler shared by a screen's scroll view and its CollapsingHeader. */
export const useCollapsingHeader = () => {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  // the expanded header's height: the content starts right under it
  const [headerHeight, setHeaderHeight] = useState(0);
  return { scrollY, onScroll, headerHeight, setHeaderHeight };
};

export interface CollapsingHeaderProps {
  scrollY: SharedValue<number>;
  title: string;
  subtitle?: string;
  /** the tile right of the large title, centred on it (logo 60, date card); fades out on scroll */
  trailing?: ReactNode;
  /** the tile right of the compact title (logo 32); none if omitted */
  compactTrailing?: ReactNode;
  /** lines the large title may take (2 by default) */
  titleLines?: number;
  /** under the row while expanded (chips, a note); fades out on scroll */
  extra?: ReactNode;
  onBack: () => void;
  backTestID?: string;
  backLabel?: string;
  /** the expanded height, for the content's top padding */
  onExpandedHeight?: (height: number) => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export const CollapsingHeader = ({
  scrollY,
  title,
  subtitle,
  trailing,
  compactTrailing,
  titleLines = 2,
  extra,
  onBack,
  backTestID,
  backLabel,
  onExpandedHeight,
  testID,
  style,
}: CollapsingHeaderProps) => {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [titleWidth, setTitleWidth] = useState(0);
  const expanded = useSharedValue(0);
  const collapsed = insets.top + COLLAPSED_HEADER_HEIGHT;
  const { fontScale } = useWindowDimensions();
  const titleSize = Math.min(
    LARGE_TITLE_MAX,
    fitTitleSize(title, titleWidth, Math.min(Math.max(fontScale, 1), fontScaleCap.display)),
  );

  // 0 at rest, 1 once the header has shrunk to its compact height
  const progress = useDerivedValue(() => {
    const range = Math.max(1, expanded.value - collapsed);
    const p = interpolate(scrollY.value, [0, range], [0, 1], Extrapolation.CLAMP);
    return reduced ? withTiming(p > 0.5 ? 1 : 0, { duration: duration.reduced }) : p;
  });

  const containerStyle = useAnimatedStyle(() =>
    expanded.value > 0
      ? {
          height: interpolate(
            scrollY.value,
            [0, expanded.value - collapsed],
            [expanded.value, collapsed],
            Extrapolation.CLAMP,
          ),
        }
      : { height: collapsed },
  );
  const largeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.6], [1, 0], Extrapolation.CLAMP),
    transform: reduced ? [] : [{ translateY: -12 * progress.value }],
  }));
  const extraStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.35], [1, 0], Extrapolation.CLAMP),
  }));
  const compactStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.5, 1], [0, 1], Extrapolation.CLAMP),
    transform: reduced ? [] : [{ translateY: 8 * (1 - progress.value) }],
  }));

  // the natural height of the content (its wrapper is never squeezed): the expanded height follows
  // it when the title wraps or the extra content changes
  const onContentLayout = (event: LayoutChangeEvent) => {
    const height = Math.round(insets.top + event.nativeEvent.layout.height + CONTENT_BOTTOM);
    if (height !== expanded.value) {
      expanded.value = height;
      onExpandedHeight?.(height);
    }
  };

  return (
    <Animated.View
      testID={testID}
      pointerEvents="box-none"
      style={[styles.header, containerStyle, style]}
    >
      <View style={[styles.content, { top: insets.top }]} onLayout={onContentLayout}>
        <View style={styles.backRow}>
          <BackButton
            tone="glass"
            onPress={onBack}
            testID={backTestID}
            accessibilityLabel={backLabel}
          />
          {/* collapsed: one line with an ellipsis next to the back button; hidden from screen readers */}
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.compactLayer, compactStyle]}
          >
            <View style={styles.titleColumn}>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={fontScaleCap.display}
                style={styles.compactTitle}
              >
                {title}
              </Text>
              {!!subtitle && (
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={fontScaleCap.display}
                  style={styles.compactSubtitle}
                >
                  {subtitle}
                </Text>
              )}
            </View>
            {compactTrailing}
          </Animated.View>
        </View>
        {/* expanded: the large title (titleLines at most) and the subtitle, the tile on the right */}
        <Animated.View style={[styles.titleRow, largeStyle]}>
          <View
            style={styles.titleColumn}
            onLayout={(event) => setTitleWidth(event.nativeEvent.layout.width)}
          >
            <Text
              accessibilityRole="header"
              numberOfLines={titleLines}
              maxFontSizeMultiplier={fontScaleCap.display}
              style={[
                styles.largeTitle,
                {
                  fontSize: titleSize,
                  lineHeight: Math.round(titleSize * 1.1),
                  letterSpacing: -titleSize * 0.025,
                },
              ]}
            >
              {title}
            </Text>
            {!!subtitle && (
              <Text maxFontSizeMultiplier={fontScaleCap.text} style={styles.subtitle}>
                {subtitle}
              </Text>
            )}
          </View>
          {trailing}
        </Animated.View>
        {!!extra && <Animated.View style={[styles.extra, extraStyle]}>{extra}</Animated.View>}
      </View>
    </Animated.View>
  );
};

export default CollapsingHeader;

const styles = StyleSheet.create((theme) => ({
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    overflow: 'hidden',
    backgroundColor: theme.colors.navy,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  // never squeezed by the animated height: its own height is the expanded content
  content: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: theme.space.gutter,
    paddingTop: theme.space.top,
  },
  // the back button alone, at the same spot in both states
  backRow: { height: hit.min, justifyContent: 'center' },
  compactLayer: {
    position: 'absolute',
    top: 0,
    left: hit.min + theme.space.m,
    right: 0,
    height: hit.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.m,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.gutter,
    marginTop: theme.space.l,
  },
  titleColumn: { flex: 1, minWidth: 0 },
  largeTitle: {
    fontFamily: theme.fontFamily.display,
    color: theme.colors.white,
    includeFontPadding: false,
  },
  subtitle: {
    ...theme.type.caption,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 6,
  },
  compactTitle: {
    fontFamily: theme.fontFamily.textHeavy,
    fontSize: 17,
    lineHeight: 22,
    color: palette.white,
  },
  compactSubtitle: {
    ...theme.type.caption,
    fontSize: 12,
    lineHeight: 15,
    color: 'rgba(255,255,255,0.8)',
  },
  extra: { marginTop: 14 },
}));
