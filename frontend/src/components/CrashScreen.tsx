import React from 'react';
import { useTranslation } from 'react-i18next';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import ErrorScreen from './ErrorScreen';

// Shown when a page crashes while rendering (the error goes to Sentry), instead of a blank page.
const CrashScreen = () => {
  const { t } = useTranslation('crash');

  return (
    <ErrorScreen
      icon={<ExclamationTriangleIcon className="w-7 h-7" aria-hidden="true" />}
      title={t('title')}
      description={t('description')}
      actions={
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          {t('reload')}
        </button>
      }
    />
  );
};

export default CrashScreen;
