import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Toast } from 'react-native-toast-message/lib/src/Toast';
import i18n from '../common/config/i18n';
import CreateUser from './CreateUser';

// A volunteer from before VIC 2.0 who signed in with another email gets an empty account and this
// form. They need the way back to the login screen, and a duplicate phone has to say why.
const mockMutate = jest.fn();
const mockLogout = jest.fn(async () => undefined);
const reset = jest.fn();
jest.mock('@gorhom/bottom-sheet', () => require('@gorhom/bottom-sheet/mock'));
jest.mock('../services/user/user.service', () => ({
  useCreateUserProfileMutation: () => ({ mutate: mockMutate, isLoading: false }),
}));
jest.mock('../services/location/location.api', () => ({
  getCounties: jest.fn(async () => []),
  getCities: jest.fn(async () => []),
}));
jest.mock('../hooks/useAuth', () => ({ useAuth: () => ({ logout: mockLogout }) }));
jest.mock('react-native-toast-message/lib/src/Toast', () => ({ Toast: { show: jest.fn() } }));
// the form rules have their own test; here every submit goes through
jest.mock('@hookform/resolvers/yup', () => ({
  yupResolver: () => async () => ({
    values: { firstName: 'Ana', lastName: 'Pop', birthday: new Date('2000-01-02'), cityId: 1 },
    errors: {},
  }),
}));

const renderScreen = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 20, right: 0, bottom: 24, left: 0 },
      }}
    >
      <NavigationContainer>
        <CreateUser navigation={{ goBack: jest.fn(), reset }} />
      </NavigationContainer>
    </SafeAreaProvider>,
  );

const submitAndFail = async (code: string) => {
  mockMutate.mockClear();
  await fireEvent.press(screen.getByTestId('page-action'));
  await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
  mockMutate.mock.calls[0][1].onError({ response: { data: { code_error: code } } });
};

it('offers the way out to a volunteer who already has an account', async () => {
  await renderScreen();
  expect(screen.getByText(i18n.t('register:create_user.existing_account.title'))).toBeTruthy();
  await fireEvent.press(screen.getByTestId('create-user-logout'));
  expect(mockLogout).toHaveBeenCalledTimes(1);
  // the screen is in the signed-out stack: without this the volunteer would stay on the form
  await waitFor(() =>
    expect(reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'landing' }] }),
  );
});

it('explains a duplicate phone as an existing account and leaves other errors as they were', async () => {
  await renderScreen();
  await submitAndFail('USER_003');
  expect(Toast.show).toHaveBeenLastCalledWith({
    type: 'error',
    text1: i18n.t('register:create_user.existing_account.error'),
  });
  await submitAndFail('USER_005');
  expect(Toast.show).toHaveBeenLastCalledWith({
    type: 'error',
    text1: expect.not.stringContaining(i18n.t('register:create_user.existing_account.error')),
  });
});
