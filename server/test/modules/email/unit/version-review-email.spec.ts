import { EmailService } from '@modules/email/service';
import { SendVersionReviewEmailPayload } from '@modules/email/dto';

/** @group platform */
describe('EmailService.sendVersionReviewEmail', () => {
  const makeService = () => {
    const emailUtilService = {
      retrieveWhiteLabelSettings: jest.fn().mockResolvedValue({ default: true }),
      retrieveSmtpSettings: jest.fn().mockResolvedValue({ SMTP_ENABLED: true }),
      init: jest.fn(),
      compileTemplate: jest.fn().mockReturnValue('<p>review email</p>'),
      sendEmail: jest.fn(),
      sendEmailWithSettings: jest.fn(),
    };
    const service = new EmailService(
      emailUtilService as never,
      {} as never,
      {
        getActiveDomainForOrg: async () => 'tj.example.com',
      } as never
    );
    jest.spyOn(service as never, 'init').mockResolvedValue(undefined as never);
    jest.spyOn(service as never, 'sendEmail').mockResolvedValue(undefined as never);
    jest.spyOn(service as never, 'compileTemplate').mockReturnValue('<p>review email</p>' as never);
    return { service };
  };
  const payload = (extra: Partial<SendVersionReviewEmailPayload> = {}) =>
    ({
      to: 'lena@example.com',
      name: 'Lena',
      actorName: 'Asha',
      reason: 'review_requested',
      note: null,
      appName: 'Help desk',
      appSlug: 'help-desk',
      workspaceSlug: 'acme',
      organizationId: 'org-1',
      reviewId: 'r-1',
      reviewTitle: 'Release v2',
      versionName: 'v2',
      ...extra,
    }) as SendVersionReviewEmailPayload;
  const reviewUrl = (service: EmailService) =>
    ((service as unknown as { compileTemplate: jest.Mock }).compileTemplate.mock.calls[0][1] as { reviewUrl: string })
      .reviewUrl;

  it('opens a review on a git branch on that branch, so the app is there to load', async () => {
    const { service } = makeService();
    await service.sendVersionReviewEmail(
      payload({ versionName: 'feature x', branchName: 'feature x' } as Partial<SendVersionReviewEmailPayload>)
    );
    expect(reviewUrl(service)).toMatch(/\/acme\/apps\/help-desk\?review=r-1&branch=feature%20x$/);
  });

  it('links a review off git without a branch', async () => {
    const { service } = makeService();
    await service.sendVersionReviewEmail(payload());
    expect(reviewUrl(service)).toMatch(/\/acme\/apps\/help-desk\?review=r-1$/);
  });

  describe('a pull request merged in git before it was approved', () => {
    const subject = async (extra: Partial<SendVersionReviewEmailPayload> = {}) => {
      const { service } = makeService();
      await service.sendVersionReviewEmail(payload({ reason: 'merged_unapproved', ...extra }));
      return (service as unknown as { sendEmail: jest.Mock }).sendEmail.mock.calls[0][1] as string;
    };

    it('says pull request by default', async () => {
      expect(await subject()).toBe('The pull request for v2 of Help desk was merged in git before it was approved');
    });

    it('says merge request when the provider calls it that', async () => {
      expect(await subject({ requestNoun: 'merge request' })).toBe(
        'The merge request for v2 of Help desk was merged in git before it was approved'
      );
    });
  });
});
