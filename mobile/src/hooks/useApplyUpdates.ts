import { useEffect } from 'react';
import * as Updates from 'expo-updates';

// expo-updates downloads a new over-the-air update in the background and applies it only on the next
// launch, so by default an update needs two launches. At launch we check, download and reload right
// away: from this version on, an update applies on the first launch after it is published. A failed
// check or download changes nothing (the app keeps the bundle it has).
export const useApplyUpdates = () => {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) {
      return;
    }
    (async () => {
      try {
        const check = await Updates.checkForUpdateAsync();
        if (!check.isAvailable) {
          return;
        }
        const result = await Updates.fetchUpdateAsync();
        if (result.isNew) {
          await Updates.reloadAsync();
        }
      } catch {
        // offline or the update server is unreachable: try again at the next launch
      }
    })();
  }, []);
};

export default useApplyUpdates;
