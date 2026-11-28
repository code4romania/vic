import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../design/tokens';

export const usePaddingTop = () => {
  const insets = useSafeAreaInsets();
  const paddingTop = insets.top + space.top;

  return paddingTop;
};
