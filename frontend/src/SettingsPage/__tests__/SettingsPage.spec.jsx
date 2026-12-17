import React from 'react';
import { fireEvent, render, screen, waitFor } from '@/test/test-utils';
import { toast } from 'react-hot-toast';
import { userService } from '@/_services/user.service';
import { authenticationService } from '@/_services/authentication.service';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import SettingsPage from '..';

// The shared lucide stub can't render Button's leadingIcon (icons[...] is a component, not an iconNode).
jest.mock('lucide-react/dynamic.mjs', () => ({ DynamicIcon: () => null }));
jest.mock('@/_ui/Layout', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div> }));
jest.mock('@/modules/AiBuilder/components/ProfileNotificationsCard', () => ({ __esModule: true, default: () => null }));
jest.mock('../TwoFactorAuthCard', () => ({ TwoFactorAuthCard: () => null }));
jest.mock('@/_services/personalAccessTokens.service', () => ({
  personalAccessTokensService: { list: () => Promise.resolve([]), create: jest.fn(), remove: jest.fn() },
}));
jest.mock('@/_services/organization.service', () => ({
  organizationService: { getOrganizations: () => Promise.resolve({ organizations: [] }) },
}));

it('Profile settings has no personal access tokens card', async () => {
  authenticationService.updateCurrentSession({
    current_organization_id: 'org-1',
    current_user: { email: 'a@b.c', first_name: 'A', last_name: 'B' },
    role: { name: 'admin' },
    admin: true,
  });
  render(
    <BreadCrumbContext.Provider value={{ updateSidebarNAV: jest.fn() }}>
      <SettingsPage />
    </BreadCrumbContext.Provider>
  );

  expect(await screen.findByRole('heading', { name: /change password/i })).toBeInTheDocument();
  expect(screen.queryByText(/personal access tokens?/i)).not.toBeInTheDocument();
});

afterEach(() => jest.restoreAllMocks());

it.each([
  [{ statusCode: 400, data: { code: 'AVATAR_IMAGE_LIMITS' } }, 'Use a smaller image or a shorter animation'],
  [
    { statusCode: 503, data: { code: 'AVATAR_PROCESSING_UNAVAILABLE' } },
    'Avatar processing is busy. Try again shortly.',
  ],
])('shows actionable feedback and keeps the saved name and existing avatar', async (error, message) => {
  const showError = jest.spyOn(toast, 'error').mockImplementation(() => {});
  jest.spyOn(userService, 'updateCurrentUser').mockResolvedValue({ first_name: 'New', last_name: 'Name' });
  jest.spyOn(userService, 'updateAvatar').mockRejectedValue(error);

  authenticationService.updateCurrentSession({
    current_organization_id: 'org-1',
    current_user: { email: 'a@b.c', first_name: 'A', last_name: 'B', avatar_id: 'avatar-1' },
    role: { name: 'admin' },
    admin: true,
  });
  const { container } = render(
    <BreadCrumbContext.Provider value={{ updateSidebarNAV: jest.fn() }}>
      <SettingsPage />
    </BreadCrumbContext.Provider>
  );

  fireEvent.change(screen.getByPlaceholderText('Enter full name'), { target: { value: 'New Name' } });
  fireEvent.change(container.querySelector('input[type="file"]'), {
    target: { files: [new File(['avatar'], 'avatar.png', { type: 'image/png' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));

  await waitFor(() => expect(showError).toHaveBeenCalledWith(message));
  expect(authenticationService.currentSessionValue.current_user).toMatchObject({
    first_name: 'New',
    last_name: 'Name',
    avatar_id: 'avatar-1',
  });
});
