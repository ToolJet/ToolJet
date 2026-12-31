import { recoverySlug } from '../../recoveryRedirect';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-hot-toast';
import { authenticationService } from '@/_services';
import OnboardingBackgroundWrapper from '@/modules/onboarding/components/OnboardingBackgroundWrapper';
import LoginPageRightPanel from '@/modules/auth/components/LoginPageRightPanel/LoginPageRightPanel';
import { ForgotPasswordForm, ForgotPasswordInfoScreen } from './components';

const ForgotPasswordPage = () => {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const orgSlug = recoverySlug(searchParams.get('oid'));
  const [showInfoScreen, setShowInfoScreen] = useState(false);
  const [email, setEmail] = useState('');

  const handleForgotPassword = async (email) => {
    try {
      await authenticationService.forgotPassword(email, undefined, orgSlug);
      toast.success(
        t('forgotPasswordPage.checkEmailForResetLink', 'Please check your email for the password reset link'),
        {
          id: 'toast-forgot-password-confirmation-code',
        }
      );
      setEmail(email);
      setShowInfoScreen(true);
    } catch (error) {
      toast.error(error.error || t('forgotPasswordPage.somethingWentWrong', 'Something went wrong, please try again'), {
        id: 'toast-forgot-password-email-error',
      });
    }
  };

  if (showInfoScreen) {
    return (
      <OnboardingBackgroundWrapper
        MiddleComponent={() => <ForgotPasswordInfoScreen email={email} organizationSlug={orgSlug} />}
      />
    );
  }

  return (
    <OnboardingBackgroundWrapper
      LeftSideComponent={() => <ForgotPasswordForm onSubmit={handleForgotPassword} />}
      RightSideComponent={LoginPageRightPanel}
    />
  );
};

export default ForgotPasswordPage;
