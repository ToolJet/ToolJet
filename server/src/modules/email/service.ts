import { Injectable, Optional } from '@nestjs/common';
import handlebars from 'handlebars';
import {
  generateInviteURL,
  generateOrgInviteURL,
  getHostForOrganization,
  getTooljetEdition,
} from 'src/helpers/utils.helper';
import { CustomDomainCacheService } from '@modules/custom-domains/cache.service';
import {
  SendWelcomeEmailPayload,
  SendOrganizationUserWelcomeEmailPayload,
  SendCommentMentionEmailPayload,
  SendPasswordResetEmailPayload,
  SendPasswordExpiredResetEmailPayload,
  SendEmailOtpPayload,
  SendUserBannedEmailPayload,
  SendWorkspaceBannedEmailPayload,
  SendAppBuildCompletedEmailPayload,
  SendVersionReviewEmailPayload,
  SendWorkflowApprovalEmailPayload,
} from '@modules/email/dto';
import { EmailUtilService } from './util.service';
import { IEmailService } from './interfaces/IService';
import { WhiteLabellingUtilService } from '@modules/white-labelling/util.service';
import { Organization } from '@entities/organization.entity';

handlebars.registerHelper('capitalize', function (value) {
  return value.charAt(0);
});

handlebars.registerHelper('highlightMentionedUser', function (comment) {
  const regex = /(\()([^)]+)(\))/g;
  return comment.replace(regex, '<span style="color: #218DE3">$2</span>');
});
handlebars.registerHelper('eq', (a, b) => a == b);
handlebars.registerHelper('or', (a, b) => {
  return a || b;
});
handlebars.registerHelper('and', (a, b) => {
  return a && b;
});

@Injectable()
export class EmailService implements IEmailService {
  protected TOOLJET_HOST;
  protected NODE_ENV;
  protected WHITE_LABEL_TEXT;
  protected WHITE_LABEL_LOGO;
  protected SUB_PATH;
  protected defaultWhiteLabelState: boolean;
  protected tooljetEdition: string;

  constructor(
    protected readonly emailUtilService: EmailUtilService,
    protected readonly whiteLabellingUtilService: WhiteLabellingUtilService,
    @Optional() protected readonly customDomainCacheService?: CustomDomainCacheService
  ) {
    this.TOOLJET_HOST = this.stripTrailingSlash(process.env.TOOLJET_HOST);
    this.SUB_PATH = process.env.SUB_PATH;
    this.NODE_ENV = process.env.NODE_ENV || 'development';
    this.tooljetEdition = getTooljetEdition();
  }

  protected registerPartials() {
    this.emailUtilService.registerPartials();
  }

  mailTransport(smtp) {
    this.emailUtilService.mailTransport(smtp);
  }

  async sendEmail(to: string | string[], subject: string, templateData: any) {
    await this.emailUtilService.sendEmail(to, subject, templateData);
  }

  async init(organizationId?: string | null) {
    const whiteLabelSettings = await this.emailUtilService.retrieveWhiteLabelSettings(organizationId);
    this.WHITE_LABEL_TEXT = whiteLabelSettings?.white_label_text;
    this.WHITE_LABEL_LOGO = whiteLabelSettings?.white_label_logo;
    this.defaultWhiteLabelState = whiteLabelSettings?.default;
    await this.emailUtilService.init(organizationId);
  }

  protected compileTemplate(templatePath: string, templateData: object) {
    return this.emailUtilService.compileTemplate(templatePath, templateData);
  }

  protected stripTrailingSlash(hostname: string) {
    return hostname?.endsWith('/') ? hostname.slice(0, -1) : hostname;
  }

  protected async getOrganization(organizationId: string): Promise<Pick<Organization, 'slug'>> {
    return Organization.findOneOrFail({ where: { id: organizationId }, select: ['slug'] });
  }

  protected async getOrganizationHost(organizationId: string): Promise<string> {
    return getHostForOrganization(organizationId, this.customDomainCacheService);
  }

  async sendWorkflowApprovalEmail(payload: SendWorkflowApprovalEmailPayload) {
    const { to, organizationId, workflowName, nodeName, description, reminder } = payload;
    if (!to.length) return;

    const [whiteLabelSettings, smtp, organization, host] = await Promise.all([
      this.emailUtilService.retrieveWhiteLabelSettings(organizationId),
      this.emailUtilService.retrieveSmtpSettings(),
      this.getOrganization(organizationId),
      this.getOrganizationHost(organizationId),
    ]);
    const whiteLabelText = whiteLabelSettings?.white_label_text;
    const whiteLabelLogo = whiteLabelSettings?.white_label_logo;
    const effectiveHost = this.stripTrailingSlash(host);
    const basePath = this.SUB_PATH ? `/${this.SUB_PATH.replace(/^\/+|\/+$/g, '')}/` : '/';
    const approvalDashboardUrl = `${effectiveHost}${basePath}${organization.slug}/workflows/approvals`;
    const subject = reminder
      ? `Reminder: approval requested for ${workflowName}`
      : `Approval requested: ${workflowName}`;
    const htmlEmailContent = this.compileTemplate('workflow_approval.hbs', {
      workflowName,
      nodeName,
      description,
      reminder,
      approvalDashboardUrl,
      whiteLabelText,
      whiteLabelLogo,
      tooljetEdition: this.tooljetEdition,
    });

    const emailData = {
      bodyHeader: subject,
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because an approval request requires your attention',
      whiteLabelText,
      whiteLabelLogo,
    };
    await Promise.all(
      to.map((recipient) =>
        this.emailUtilService.sendEmailWithSettings(recipient, subject, emailData, smtp, whiteLabelText)
      )
    );
  }
  async sendWelcomeEmail(payload: SendWelcomeEmailPayload) {
    const {
      to,
      name,
      invitationtoken,
      organizationInvitationToken,
      organizationId,
      organizationName,
      sender,
      redirectTo,
    } = payload;
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const isOrgInvite = organizationInvitationToken && sender && organizationName;
    const inviteUrl = generateInviteURL(
      invitationtoken,
      organizationInvitationToken,
      organizationId,
      null,
      redirectTo,
      host
    );
    const subject = isOrgInvite ? `Welcome to ${organizationName || 'ToolJet'}` : 'Set up your account!';
    const footerText = isOrgInvite
      ? 'You have received this email as an invitation to join ToolJet’s workspace'
      : 'You have received this email to confirm your email address';

    // Format expiry date from the stored token expiry in the DB
    let expiryDate: string | null = null;
    if (payload.invitationTokenExpiry) {
      expiryDate = new Date(payload.invitationTokenExpiry).toLocaleString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
      });
    }

    const templateData = {
      name: name || '',
      inviteUrl,
      sender,
      organizationName,
      expiryDate,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const templatePath = isOrgInvite
      ? this.defaultWhiteLabelState
        ? 'default_invite_user.hbs'
        : 'invite_user.hbs'
      : this.defaultWhiteLabelState
        ? 'default_setup_account.hbs'
        : 'setup_account.hbs';
    const htmlEmailContent = this.compileTemplate(templatePath, templateData);

    return await this.sendEmail(to, subject, {
      bodyHeader: subject,
      bodyContent: htmlEmailContent,
      footerText: footerText,
      inviteUrl,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendOrganizationUserWelcomeEmail(payload: SendOrganizationUserWelcomeEmailPayload) {
    const { to, name, sender, invitationtoken, organizationName, organizationId, redirectTo, invitationTokenExpiry } =
      payload;
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const subject = `Welcome to ${organizationName || 'ToolJet'}`;
    const inviteUrl = generateOrgInviteURL(invitationtoken, organizationId, true, redirectTo, host);
    let expiryDate: string | null = null;
    if (invitationTokenExpiry) {
      expiryDate = new Date(invitationTokenExpiry).toLocaleString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
      });
    }
    const templateData = {
      name: name || '',
      inviteUrl,
      sender,
      organizationName,
      expiryDate,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const templatePath = this.defaultWhiteLabelState ? 'default_invite_user.hbs' : 'invite_user.hbs';
    const htmlEmailContent = this.compileTemplate(templatePath, templateData);

    return await this.sendEmail(to, subject, {
      bodyHeader: subject,
      bodyContent: htmlEmailContent,
      inviteUrl,
      footerText: 'You have received this email as an invitation to join ToolJet’s workspace',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendPasswordResetEmail(payload: SendPasswordResetEmailPayload) {
    const { to, token, firstName, organizationId, redirectTo, orgSlug, forgotPasswordTokenExpiry } = payload;
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const effectiveHost = this.stripTrailingSlash(host);
    const subject = 'Reset your password';
    const basePath = this.SUB_PATH ? this.SUB_PATH : '/';
    const appSlug = redirectTo?.match(/^\/applications\/([^/?]+)/)?.[1];
    const url = appSlug
      ? `${effectiveHost}${basePath}applications/${appSlug}/reset-password/${token}?redirectTo=${encodeURIComponent(redirectTo)}`
      : `${effectiveHost}${basePath}reset-password/${token}${orgSlug ? `?oid=${encodeURIComponent(orgSlug)}` : ''}`;

    let expiryDate: string | null = null;
    if (forgotPasswordTokenExpiry) {
      expiryDate = new Date(forgotPasswordTokenExpiry).toLocaleString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
      });
    }

    const templateData = {
      name: firstName || '',
      resetLink: url,
      expiryDate,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const templatePath = this.defaultWhiteLabelState ? 'default_reset_password.hbs' : 'reset_password.hbs';
    const htmlEmailContent = this.compileTemplate(templatePath, templateData);

    return await this.sendEmail(to, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because a request to reset your password was made',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendPasswordExpiredResetEmail(payload: SendPasswordExpiredResetEmailPayload) {
    const { to, token, firstName, organizationId, redirectTo, orgSlug } = payload;
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const effectiveHost = this.stripTrailingSlash(host);
    const subject = 'Reset your expired password';
    const basePath = this.SUB_PATH ? this.SUB_PATH : '/';
    const appSlug = redirectTo?.match(/^\/applications\/([^/?]+)/)?.[1];
    const url = appSlug
      ? `${effectiveHost}${basePath}applications/${appSlug}/reset-password/${token}?redirectTo=${encodeURIComponent(redirectTo)}`
      : redirectTo
        ? `${effectiveHost}${basePath}reset-password/${token}?redirectTo=${encodeURIComponent(redirectTo)}${orgSlug ? `&oid=${encodeURIComponent(orgSlug)}` : ''}`
        : `${effectiveHost}${basePath}reset-password/${token}${orgSlug ? `?oid=${encodeURIComponent(orgSlug)}` : ''}`;
    const templateData = {
      name: firstName || '',
      resetLink: url,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const templatePath = this.defaultWhiteLabelState ? 'default_password_expired.hbs' : 'password_expired.hbs';
    const htmlEmailContent = this.compileTemplate(templatePath, templateData);

    return await this.sendEmail(to, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because your password has expired',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendOtpEmail(payload: SendEmailOtpPayload) {
    const { name, otp, email } = payload;
    await this.init();
    const subject = 'ToolJet | OTP to Verify Email';
    const templateData = {
      name,
      otp,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const templatePath = 'otp_verify.hbs';
    const htmlEmailContent = this.compileTemplate(templatePath, templateData);

    return await this.sendEmail(email, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because a request to signUp was made',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendUserBannedEmail(payload: SendUserBannedEmailPayload) {
    const { to, name } = payload;
    await this.init();
    const subject = `Your ${this.WHITE_LABEL_TEXT || 'ToolJet'} account has been suspended`;
    const templateData = {
      name: name || to,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const htmlEmailContent = this.compileTemplate('user_banned.hbs', templateData);
    return await this.sendEmail(to, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because your account has been suspended',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendWorkspaceBannedEmail(payload: SendWorkspaceBannedEmailPayload) {
    const { to, adminName, workspaceName } = payload;
    await this.init();
    const subject = `Workspace "${workspaceName}" has been suspended`;
    const templateData = {
      adminName: adminName || to,
      workspaceName,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const htmlEmailContent = this.compileTemplate('workspace_banned.hbs', templateData);
    return await this.sendEmail(to, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because a workspace you administer has been suspended',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  /**
   * "Your app is ready" — sent once, when an AI build finishes generating an app for the first
   * time. Its whole reason for existing is the user who started a long build and went to look at
   * something else, so the body is one line and the button goes straight into the app.
   *
   * The URL is assembled here rather than by the caller so it picks up custom domains and
   * SUB_PATH the same way every other email does. It points at the EDITOR: an AI-generated app
   * has never been released, so the public launch route would 404.
   */
  async sendAppBuildCompletedEmail(payload: SendAppBuildCompletedEmailPayload) {
    const { to, name, appName, appSlug, workspaceSlug, organizationId } = payload;
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const effectiveHost = this.stripTrailingSlash(host);
    const basePath = this.SUB_PATH ? this.SUB_PATH : '/';
    const appUrl = `${effectiveHost}${basePath}${workspaceSlug}/apps/${appSlug}`;
    const productName = this.WHITE_LABEL_TEXT || 'ToolJet';
    const subject = `Your ${productName} app is ready!`;

    const templateData = {
      name: name || '',
      appName,
      appUrl,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
      tooljetEdition: this.tooljetEdition,
    };
    const htmlEmailContent = this.compileTemplate('ai_app_ready.hbs', templateData);

    return await this.sendEmail(to, subject, {
      bodyContent: htmlEmailContent,
      footerText: 'You have received this email because you asked ToolJet to build an app',
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  /**
   * Version reviews: someone was asked to review, mentioned, or the review they opened or review
   * was decided on or released. The button opens the review in the editor (?review=<id>).
   */
  async sendVersionReviewEmail(payload: SendVersionReviewEmailPayload) {
    const { to, name, actorName, reason, note, appName, appSlug, workspaceSlug, organizationId } = payload;
    const { reviewId, reviewTitle, versionName, branchName } = payload;
    const requestNoun = payload.requestNoun ?? 'pull request';
    await this.init(organizationId);
    const host = await getHostForOrganization(organizationId, this.customDomainCacheService);
    const basePath = this.SUB_PATH ? this.SUB_PATH : '/';
    const reviewUrl = `${this.stripTrailingSlash(host)}${basePath}${workspaceSlug}/apps/${appSlug}?review=${reviewId}${
      branchName ? `&branch=${encodeURIComponent(branchName)}` : ''
    }`;
    const copy = {
      review_requested: [`${actorName} asked you to review ${versionName} of ${appName}`, 'Review changes'],
      mentioned: [`${actorName} mentioned you in a review of ${appName}`, 'Open the review'],
      approved: [`${actorName} approved ${versionName} of ${appName}`, 'Open the review'],
      changes_requested: [`${actorName} asked for changes to ${versionName} of ${appName}`, 'See what to change'],
      released: [`${actorName} released ${versionName} of ${appName}`, 'Open the review'],
      overridden: [`${actorName} allowed ${versionName} of ${appName} to go out without approval`, 'Open the review'],
      rereview_requested: [
        `${actorName} made the changes and asked you to review ${versionName} of ${appName} again`,
        'Review changes',
      ],
      approvals_reset: [
        `${versionName} of ${appName} was changed after it was approved, so its approval was reset`,
        'Open the review',
      ],
      approvals_reset_commit: [
        `${actorName} committed new changes to ${versionName} of ${appName}, so its approval was reset`,
        'Review changes',
      ],
      approvals_reset_pull: [
        `${actorName} pulled new changes into ${versionName} of ${appName}, so its approval was reset`,
        'Review changes',
      ],
      // The merge happened in git, so no ToolJet user is named.
      merged_unapproved: [
        `The ${requestNoun} for ${versionName} of ${appName} was merged in git before it was approved`,
        'Open the review',
      ],
    }[reason];
    if (!copy) return;
    const [headline, buttonText] = copy;
    const htmlEmailContent = this.compileTemplate('version_review.hbs', {
      name: name || '',
      headline,
      buttonText,
      reviewTitle,
      note,
      reviewUrl,
      whiteLabelText: this.WHITE_LABEL_TEXT,
    });
    return await this.sendEmail(to, headline, {
      bodyContent: htmlEmailContent,
      footerText: `You have received this email because you take part in reviews of ${appName}`,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }

  async sendCommentMentionEmail(payload: SendCommentMentionEmailPayload) {
    const { to, name, actorName, note, appName, appSlug, workspaceSlug, organizationId, threadId } = payload;
    await this.init(organizationId);
    const host = await this.getOrganizationHost(organizationId);
    const basePath = this.SUB_PATH ? this.SUB_PATH : '/';
    const threadUrl = `${this.stripTrailingSlash(host)}${basePath}${workspaceSlug}/apps/${appSlug}?thread=${threadId}`;
    const headline = `${actorName} mentioned you in a comment on ${appName}`;
    const htmlEmailContent = this.compileTemplate('comment_mention.hbs', {
      name: name || '',
      headline,
      note,
      threadUrl,
      whiteLabelText: this.WHITE_LABEL_TEXT,
    });
    return await this.sendEmail(to, headline, {
      bodyContent: htmlEmailContent,
      footerText: `You have received this email because you were mentioned in a comment on ${appName}`,
      whiteLabelText: this.WHITE_LABEL_TEXT,
      whiteLabelLogo: this.WHITE_LABEL_LOGO,
    });
  }
}
