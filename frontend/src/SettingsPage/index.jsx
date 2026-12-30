import ConnectedAIClientsCard from './ConnectedAIClientsCard';
import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';

import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { decodeEntities } from '@/_helpers/utils';
import { userService } from '@/_services/user.service';
import { sessionService } from '@/_services/session.service';
import { authenticationService } from '@/_services/authentication.service';

import { TwoFactorAuthCard } from './TwoFactorAuthCard';
import ProfileNotificationsCard from '@/modules/AiBuilder/components/ProfileNotificationsCard';

const avatarUploadMessages = new Map([
  ['AVATAR_INVALID_IMAGE', 'Choose a valid JPEG, PNG, GIF, or WebP image'],
  ['AVATAR_FORMAT_MISMATCH', 'Choose a file whose extension matches its image format'],
  ['AVATAR_IMAGE_LIMITS', 'Use a smaller image or a shorter animation'],
  ['AVATAR_PROCESSING_UNAVAILABLE', 'Avatar processing is busy. Try again shortly.'],
]);

function avatarUploadErrorMessage(error) {
  if (error?.statusCode === 413) return 'Choose an avatar under 2 MB';
  return avatarUploadMessages.get(error?.data?.code) ?? 'Could not update your avatar. Try again.';
}

function SettingsPage(props) {
  const currentSession = authenticationService.currentSessionValue;
  const email = currentSession?.current_user.email;
  const [fullName, setFullName] = React.useState(
    joinNames(currentSession?.current_user.first_name, currentSession?.current_user.last_name)
  );
  const [currentpassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [updateInProgress, setUpdateInProgress] = React.useState(false);
  const [passwordChangeInProgress, setPasswordChangeInProgress] = React.useState(false);
  const [selectedFile, setSelectedFile] = React.useState(null);
  const focusRef = React.useRef(null);
  const { t } = useTranslation();
  const [helperText, setHelperText] = useState('');
  const [validPassword, setValidPassword] = useState(true);

  function joinNames(firstName, lastName) {
    if (lastName && lastName.trim() !== '') {
      return `${firstName} ${lastName}`;
    } else {
      return firstName;
    }
  }

  const handleNameSplit = (fullName) => {
    const words = fullName.trim().split(' ');
    const firstName = words.length > 1 ? words.slice(0, -1).join(' ') : words[0];
    const lastName = words.length > 1 ? words[words.length - 1] : '';
    return [firstName, lastName];
  };

  const updateDetails = async () => {
    const fullNameMatch = fullName.match(/^ *$/);
    if (fullNameMatch !== null) {
      toast.error(`Name can't be empty!`, {
        position: 'top-center',
      });
      return;
    }

    setUpdateInProgress(true);
    try {
      const [firstName, lastName] = handleNameSplit(fullName);
      const updatedUser = await userService.updateCurrentUser(firstName, lastName);
      setFullName(joinNames(updatedUser?.first_name, updatedUser?.last_name));
      let avatar;
      let avatarErrorMessage;
      if (selectedFile) {
        try {
          const formData = new FormData();
          formData.append('file', selectedFile);
          avatar = await userService.updateAvatar(formData);
        } catch (error) {
          avatarErrorMessage = avatarUploadErrorMessage(error);
        }
      }

      const activeSession = authenticationService.currentSessionValue;
      if (activeSession?.current_user && activeSession.current_user.id === currentSession.current_user.id) {
        authenticationService.updateCurrentSession({
          ...activeSession,
          current_user: {
            ...activeSession.current_user,
            first_name: updatedUser.first_name,
            last_name: updatedUser.last_name,
            ...(avatar && { avatar_id: avatar.id }),
          },
          isUserUpdated: true,
        });
      }
      if (avatarErrorMessage) {
        toast.error(avatarErrorMessage);
      } else {
        toast.success('Details updated!', { duration: 3000 });
      }
    } catch {
      toast.error('Something went wrong');
    } finally {
      setUpdateInProgress(false);
    }
  };

  const handlePasswordInput = (input) => {
    setNewPassword(input);
    const trimmedInput = input.trim();
    if (trimmedInput.length > 100) {
      // setHelperText('Password should be Max 100 characters');
      setValidPassword(false);
    } else if (trimmedInput.length < 5 && trimmedInput.length > 0) {
      // setHelperText('Password should be at least 5 characters');
      setValidPassword(false);
    } else {
      setHelperText('');
      setValidPassword(true);
    }
  };

  const handleConfirmPasswordInput = (input) => {
    setConfirmPassword(input);
  };

  const changePassword = async () => {
    const trimmedCurrentPassword = currentpassword.trim();
    const trimmedNewPassword = newPassword.trim();
    const trimmedConfirmPassword = confirmPassword.trim();

    const errorMsg =
      (trimmedCurrentPassword.length === 0 && 'Current password') ||
      (trimmedNewPassword.length === 0 && 'New password') ||
      (trimmedConfirmPassword.length === 0 && 'Confirm new password');

    if (errorMsg) {
      toast.error(errorMsg + " can't be empty!", {
        duration: 3000,
      });
      return;
    }
    if (trimmedCurrentPassword === trimmedNewPassword) {
      toast.error("New password can't be the same as the current one!", {
        duration: 3000,
      });
      return;
    }
    if (trimmedNewPassword !== trimmedConfirmPassword) {
      toast.error('New password and confirm new password should be same', {
        duration: 3000,
      });
      return;
    }

    setPasswordChangeInProgress(true);
    try {
      await userService.changePassword(trimmedCurrentPassword, trimmedNewPassword);
      toast.success('Password updated. Please sign in again.', {
        duration: 3000,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      // The server ends every session, including this one
      Promise.resolve(sessionService.logout()).catch(() => {});
    } catch (error) {
      const backendMessage = error?.data?.message;
      const specificRequirementMessage =
        'Password must be 12–24 characters and may include letters, numbers and special characters';

      // Check if the backend message exactly matches the specific password requirement message
      const errorMessage =
        backendMessage === specificRequirementMessage
          ? backendMessage
          : 'Please verify that you have entered the correct password';

      toast.error(errorMessage, {
        duration: 3000,
      });
    }
    setPasswordChangeInProgress(false);
  };

  const newPasswordKeyPressHandler = async (event) => {
    if (event.key === 'Enter') {
      await focusRef.current.focus();
    }
  };

  const confirmPasswordKeyPressHandler = async (event) => {
    if (event.key === 'Enter') {
      await changePassword();
    }
  };

  return (
    <>
      <div className="wrapper">
        <div className="page-wrapper profile-page-content-wrap">
          {/* The 1px of top padding is load-bearing: the page's 40px of spacing sits on the
              wrapper outside this scroller, so the first card starts flush at the scroll
              edge and the top 1px of its border gets shaved off the moment the user
              scrolls even slightly. */}
          <div style={{ height: `calc(100vh - 2.5rem - 48px)`, overflowY: 'auto', paddingTop: '1px' }}>
            <div className="container-xl">
              <div className="card profile-page-card">
                <div className="card-header">
                  <h3 className="card-title" data-cy="card-title-profile">
                    {t('header.profileSettingPage.profile', 'Profile')}
                  </h3>
                </div>
                <div className="card-body">
                  <div className="row">
                    <div className="col">
                      <div className="mb-3 tj-app-input">
                        <label className="form-label" data-cy="first-name-label">
                          Name
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          name="first-name"
                          placeholder={'Enter full name'}
                          value={decodeEntities(fullName)}
                          onChange={(event) => setFullName(event.target.value)}
                          autoComplete="off"
                          data-cy="name-input-field"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="row">
                    <div className="col">
                      <div className="mb-3 tj-app-input">
                        <label className="form-label" data-cy="email-label">
                          {t('header.profileSettingPage.email', 'Email address')}
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          name="email"
                          value={email}
                          readOnly
                          disabled
                          data-cy="email-input"
                          autoComplete="off"
                        />
                      </div>
                    </div>
                    <div className="col">
                      <div className="mb-3 tj-app-input">
                        <label className="form-label" data-cy="avatar-label">
                          {t('header.profileSettingPage.avatar', 'Avatar')}
                        </label>
                        <input
                          onChange={(e) => {
                            const file = e.target.files[0];
                            const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/apng', 'image/gif', 'image/webp'];
                            if (!ALLOWED_TYPES.includes(file.type)) {
                              toast.error('Only JPEG, PNG, GIF, and WebP images are allowed');
                              e.target.value = null;
                              return;
                            }
                            if (Math.round(file.size / 1024) > 2048) {
                              toast.error('File size cannot exceed more than 2MB');
                              e.target.value = null;
                            } else {
                              setSelectedFile(file);
                            }
                          }}
                          accept="image/jpeg,image/png,image/apng,image/gif,image/webp"
                          type="file"
                          className="form-control"
                          data-cy="avatar-upload-field"
                        />
                      </div>
                    </div>
                  </div>
                  <ButtonSolid isLoading={updateInProgress} onClick={updateDetails} data-cy="update-button">
                    {t('header.profileSettingPage.update', 'Update')}
                  </ButtonSolid>
                  {/* An !important style on theme.scss is making the last child of every .card-body color to #c3c3c3!.  */}
                  {/* The div below is a placeholder to prevent it from affecting the button above.  */}
                  <div></div>
                </div>
              </div>
              <div className="card profile-page-card tw-mt-16">
                <div className="card-header">
                  <h3 className="card-title" data-cy="card-title-change-password">
                    {t('header.profileSettingPage.changePassword', 'Change password')}
                  </h3>
                </div>
                <div className="card-body">
                  <div className="row">
                    <div className="col">
                      <div className="mb-3 tj-app-input">
                        <label className="form-label" data-cy="current-password-label">
                          {t('header.profileSettingPage.currentPassword', 'Current password')}
                        </label>
                        <input
                          type="password"
                          className="form-control"
                          name="last-name"
                          placeholder={t('header.profileSettingPage.enterCurrentPassword', 'Enter current password')}
                          value={currentpassword}
                          onChange={(event) => setCurrentPassword(event.target.value)}
                          data-cy="current-password-input"
                        />
                      </div>
                    </div>
                    <div className="col">
                      <div className="mb-3 tj-app-input">
                        <label className="form-label" data-cy="new-password-label">
                          {t('header.profileSettingPage.newPassword', 'New password')}
                        </label>
                        <input
                          type="password"
                          className="form-control"
                          name="last-name"
                          placeholder={t('header.profileSettingPage.enterNewPassword', 'Enter new password')}
                          value={newPassword}
                          onChange={(event) => handlePasswordInput(event.target.value)}
                          onKeyPress={newPasswordKeyPressHandler}
                          data-cy="new-password-input"
                        />
                        <small style={{ color: !validPassword ? 'red' : undefined }} data-cy="password-helper-text">
                          {helperText}
                        </small>
                      </div>
                    </div>
                  </div>
                  <div className="w-50 confirm-input">
                    <div className="mb-3 tj-app-input">
                      <label className="form-label" data-cy="confirm-password-label">
                        {t('header.profileSettingPage.confirmNewPassword', 'Confirm new password')}
                      </label>
                      <input
                        type="password"
                        className="form-control"
                        name="last-name"
                        placeholder={t('header.profileSettingPage.confirmNewPassword', 'Confirm new password')}
                        value={confirmPassword}
                        ref={focusRef}
                        onChange={(event) => handleConfirmPasswordInput(event.target.value)}
                        onKeyPress={confirmPasswordKeyPressHandler}
                        data-cy="confirm-password-input"
                      />
                    </div>
                  </div>
                  <ButtonSolid
                    isLoading={passwordChangeInProgress}
                    disabled={newPassword.trim().length < 5 || confirmPassword.trim().length < 5 || !validPassword}
                    onClick={changePassword}
                    data-cy="change-password-button"
                  >
                    {t('header.profileSettingPage.changePassword', 'Change password')}
                  </ButtonSolid>
                  {/* An !important style on theme.scss is making the last child of every .card-body color to #c3c3c3!.  */}
                  {/* The div below is a placeholder to prevent it from affecting the button above.  */}
                  <div></div>
                </div>
              </div>
              <TwoFactorAuthCard darkMode={props.darkMode} />
              <ConnectedAIClientsCard />
              <ProfileNotificationsCard />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default SettingsPage;
