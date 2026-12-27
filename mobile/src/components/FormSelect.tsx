import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { BottomSheetFlatList, BottomSheetModal, BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { useTranslation } from 'react-i18next';
import { Control, Controller } from 'react-hook-form';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../common/theme/tokens';
import { PressableScale, Sheet, VText, VTextField } from './ui';
import { INLINE_MAX, Select } from '../design/components/Select';
import { EventIcon } from './events/EventIcons';
import { AppText } from '../design/components/Text';
import { palette } from '../design/tokens';

// Longer lists (counties, cities) open in a tall sheet with a search field.
const LONG_LIST = 12;

// Case and diacritics don't matter when searching ("brasov" finds "Brașov").
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export interface ISelectItem {
  label: string;
  key: string | number;
  /** short text on the right of the row, e.g. an event's date („13 NOV”) */
  detail?: string;
}

export interface FormSelectProps {
  control: Control<Record<string, any>>;
  options: ISelectItem[];
  name: string;
  label: string;
  placeholder: string;
  error: any;
  required?: boolean;
  /** „opțional” beside the label */
  optional?: boolean;
  /** Tapping the current option again clears the field. */
  allowDeselect?: boolean;
  disabled?: boolean;
  /** kept for older callers; the VIC 2.0 field has no leading icon */
  accessoryLeft?: unknown;
  /**
   * up to how many options unfold under the field (INLINE_MAX by default); more open the sheet.
   * Low for a field near a sticky bottom bar, where an unfolded list would hide under the bar.
   */
  inlineMax?: number;
}

const Check = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Path
      d="m5 12 5 5 9-10"
      stroke={colors.navy}
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

const Option = ({
  option,
  active,
  onPress,
  testID,
}: {
  option: ISelectItem;
  active: boolean;
  onPress: () => void;
  testID: string;
}) => (
  <PressableScale
    onPress={onPress}
    pressedScale={0.99}
    style={styles.option}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    testID={testID}
  >
    <VText variant={active ? 'bodyStrong' : 'body'} style={styles.text}>
      {option.label}
    </VText>
    {!!option.detail && (
      <AppText variant="overline" color={palette.ink2}>
        {option.detail}
      </AppText>
    )}
    {active && <Check />}
  </PressableScale>
);

/**
 * react-hook-form select on the „Îndrăzneț” Select: up to 6 options unfold in a menu under the
 * field; longer lists open a sheet (with search above 12 options).
 */
const FormSelect: React.FC<FormSelectProps> = ({
  control,
  options,
  name,
  label,
  placeholder,
  error,
  required,
  optional,
  allowDeselect,
  disabled,
  inlineMax = INLINE_MAX,
}: FormSelectProps) => {
  const { t } = useTranslation('general');
  const insets = useSafeAreaInsets();
  const sheet = useRef<BottomSheetModal>(null);
  const long = options.length > LONG_LIST;
  const [query, setQuery] = useState('');
  const nextValue = (key: ISelectItem['key'], current: unknown) =>
    allowDeselect && key === current ? null : key;
  const filtered = useMemo(() => {
    const needle = normalize(query);
    return needle
      ? options.filter((option) => normalize(`${option.label}`).includes(needle))
      : options;
  }, [options, query]);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { onChange, value } }) => (
        <Select
          label={label}
          required={required}
          optional={optional}
          options={options}
          value={value}
          onChange={(key) => onChange(nextValue(key, value))}
          placeholder={placeholder}
          error={error?.message}
          disabled={disabled}
          testID={`select-${name}`}
          optionTestID={(key) => `select-${name}-option-${key}`}
          // up to INLINE_MAX options unfold under the field; longer lists open the sheet
          inlineMax={inlineMax}
          onOpenSheet={() => sheet.current?.present()}
          renderSheet={() =>
            options.length > inlineMax ? (
              <Sheet
                ref={sheet}
                title={label}
                testID={`select-${name}-sheet`}
                fullHeight={long}
                scrollable={!long}
                closeLabel={`${t('close')}`}
                onDismiss={() => setQuery('')}
              >
                {long ? (
                  <>
                    <View style={styles.search}>
                      <VTextField
                        label={`${t('search_list')}`}
                        value={query}
                        onChangeText={setQuery}
                        InputComponent={BottomSheetTextInput}
                        autoCorrect={false}
                        returnKeyType="search"
                        leading={<EventIcon name="search" size={18} color={colors.muted} />}
                        testID={`select-${name}-search`}
                      />
                    </View>
                    <BottomSheetFlatList
                      data={filtered}
                      keyExtractor={(option: ISelectItem) => `${option.key}`}
                      keyboardShouldPersistTaps="handled"
                      keyboardDismissMode="on-drag"
                      contentContainerStyle={[styles.list, { paddingBottom: 24 + insets.bottom }]}
                      initialNumToRender={20}
                      ListEmptyComponent={
                        <VText variant="sub" style={styles.empty}>
                          {`${t('no_results', { query })}`}
                        </VText>
                      }
                      renderItem={({ item: option }: { item: ISelectItem }) => (
                        <Option
                          option={option}
                          active={option.key === value}
                          onPress={() => {
                            // Blur the search before closing/unmounting it, so focus cannot fall
                            // back to an input in the underlying form.
                            Keyboard.dismiss();
                            onChange(nextValue(option.key, value));
                            sheet.current?.dismiss();
                          }}
                          testID={`select-${name}-option-${option.key}`}
                        />
                      )}
                    />
                  </>
                ) : (
                  <View>
                    {options.map((option) => (
                      <Option
                        key={option.key}
                        option={option}
                        active={option.key === value}
                        onPress={() => {
                          Keyboard.dismiss();
                          onChange(nextValue(option.key, value));
                          sheet.current?.dismiss();
                        }}
                        testID={`select-${name}-option-${option.key}`}
                      />
                    ))}
                  </View>
                )}
              </Sheet>
            ) : null
          }
        />
      )}
    />
  );
};

export default FormSelect;

const styles = StyleSheet.create({
  text: { flex: 1 },
  search: { paddingHorizontal: 20 },
  list: { paddingHorizontal: 20, paddingBottom: 24 },
  empty: { paddingVertical: 24, textAlign: 'center' },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
});
