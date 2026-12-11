import { EmailService } from '@modules/email/service';
import { EmailUtilService } from '@modules/email/util.service';

/** @group platform */
describe('EmailService.sendCommentMentionEmail', () => {
  const payload = {
    to: 'ada@example.com',
    name: 'Ada',
    actorName: 'Grace Hopper',
    note: 'Can you check this, @Ada?',
    appName: 'Orders',
    appSlug: 'orders',
    workspaceSlug: 'acme',
    organizationId: 'org-1',
    threadId: 'thread-1',
  };

  const makeService = (compileTemplate: jest.Mock) => {
    const service = new EmailService({ compileTemplate } as never, {} as never, {} as never);
    jest.spyOn(service, 'init').mockResolvedValue(undefined);
    const sendEmail = jest.spyOn(service, 'sendEmail').mockResolvedValue(undefined);
    jest.spyOn(service as never, 'getOrganizationHost').mockResolvedValue('https://acme.example.com/' as never);
    return { service, sendEmail };
  };

  it('should link to the thread in the app and name who mentioned the recipient', async () => {
    const compileTemplate = jest.fn().mockReturnValue('<p>mention</p>');
    const { service, sendEmail } = makeService(compileTemplate);

    await service.sendCommentMentionEmail(payload);

    expect(compileTemplate).toHaveBeenCalledWith(
      'comment_mention.hbs',
      expect.objectContaining({
        name: 'Ada',
        headline: 'Grace Hopper mentioned you in a comment on Orders',
        note: 'Can you check this, @Ada?',
        threadUrl: 'https://acme.example.com/acme/apps/orders?thread=thread-1',
      })
    );
    expect(sendEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Grace Hopper mentioned you in a comment on Orders',
      expect.objectContaining({ bodyContent: '<p>mention</p>' })
    );
  });

  it('should render the template with the note and the link', async () => {
    const util = new EmailUtilService({} as never, {} as never, { get: () => undefined } as never, {} as never);
    const compileTemplate = jest.fn((path: string, data: object) => util.compileTemplate(path, data));
    const { service } = makeService(compileTemplate);

    await service.sendCommentMentionEmail(payload);

    const html = compileTemplate.mock.results[0].value as string;
    expect(html).toContain('Can you check this, @Ada?');
    // Handlebars escapes `=` in the query string (`&#x3D;`); mail clients decode it in the href.
    expect(html).toContain('href="https://acme.example.com/acme/apps/orders?thread&#x3D;thread-1"');
  });
});
