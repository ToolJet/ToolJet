// '@/_services' loads before HomePage: HomePage's first import reaches an import cycle that only resolves from this end.
import { authenticationService, aiOnboardingService, libraryAppService } from '@/_services';
import { HomePageComponent } from '../HomePage';
import { toast } from 'react-hot-toast';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { websitePromptApp } from '../websitePrompt';

// handleAiOnboarding is what turns the website cookies into a deploy, a create, or the denied modal.
// The instance is built directly: its collaborators are stubbed so each test sees one decision.
const build = ({ aiCookies, canCreate = true, appType = 'front-end', realDeploy = false }) => {
  jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue({ ai_cookies: aiCookies });
  const page = new HomePageComponent({ appType });
  page.setState = jest.fn();
  page.canCreateApp = jest.fn(() => canCreate);
  page.createApp = jest.fn();
  if (!realDeploy) page.deployApp = jest.fn().mockResolvedValue({});
  page.eraseAIOnboardingRelatedCookies = jest.fn();
  return page;
};

// Layout loads the branches store after HomePage mounts, so onboarding loads it itself and waits.
const stubBranchesInitialize = (initialize) => {
  const { actions } = useWorkspaceBranchesStore.getState();
  useWorkspaceBranchesStore.setState({ actions: { ...actions, initialize } });
};

describe('HomePage.handleAiOnboarding', () => {
  beforeEach(() => {
    stubBranchesInitialize(jest.fn().mockResolvedValue(undefined));
    jest.spyOn(libraryAppService, 'defaultAppName').mockResolvedValue({ name: 'Expense reimbursement' });
    jest.spyOn(aiOnboardingService, 'deleteAiCookies').mockResolvedValue({});
  });

  afterEach(() => jest.restoreAllMocks());

  it('deploys the template under the default name when the user can create apps', async () => {
    const page = build({ aiCookies: { tj_template_id: 'expense-reimbursement' } });
    page.handleAiOnboarding();

    await Promise.resolve();
    await new Promise(process.nextTick);
    expect(page.setState).toHaveBeenCalledWith({ showAIOnboardingLoadingScreen: true });
    expect(page.deployApp).toHaveBeenCalledWith(expect.any(Event), 'Expense reimbursement', {
      id: 'expense-reimbursement',
    });
    expect(page.eraseAIOnboardingRelatedCookies).not.toHaveBeenCalled();
  });

  it('opens the access modal and erases the cookies at once when the user cannot create apps', () => {
    const page = build({ aiCookies: { tj_template_id: 'expense-reimbursement' }, canCreate: false });
    page.handleAiOnboarding();

    expect(page.setState).toHaveBeenCalledWith({ showInsufficentPermissionModal: true });
    expect(page.eraseAIOnboardingRelatedCookies).toHaveBeenCalledTimes(1);
    expect(page.deployApp).not.toHaveBeenCalled();
    expect(page.createApp).not.toHaveBeenCalled();
  });

  it('does not erase the cookies a second time when the modal is dismissed', () => {
    const page = build({ aiCookies: { tj_template_id: 'x' }, canCreate: false });
    page.onPermissionDeniedModalHide();

    expect(page.setState).toHaveBeenCalledWith({ showInsufficentPermissionModal: false });
    expect(page.eraseAIOnboardingRelatedCookies).not.toHaveBeenCalled();
  });

  it('creates the app from the prompt when the website left one', async () => {
    const page = build({ aiCookies: { tj_ai_prompt: 'a%20crm' } });
    await page.handleAiOnboarding();

    // Last arg: the build mode websitePromptApp picks (undefined without the enterprise module); websitePrompt.spec covers which
    const { buildMode } = await websitePromptApp('a%20crm');
    expect(page.createApp).toHaveBeenCalledWith(
      expect.stringMatching(/^Untitled App: /),
      undefined,
      'a crm',
      undefined,
      buildMode
    );
    expect(page.deployApp).not.toHaveBeenCalled();
  });

  it('loads the branches before it deploys the template, so the deploy carries the branch', async () => {
    let finishLoading;
    stubBranchesInitialize(jest.fn(() => new Promise((resolve) => (finishLoading = resolve))));
    const page = build({ aiCookies: { tj_template_id: 'expense-reimbursement' } });
    page.handleAiOnboarding();
    await new Promise(process.nextTick);

    expect(libraryAppService.defaultAppName).not.toHaveBeenCalled();
    expect(page.deployApp).not.toHaveBeenCalled();

    useWorkspaceBranchesStore.setState({ activeBranchId: 'b1-id', currentBranch: { id: 'b1-id', name: 'b1' } });
    finishLoading();
    await new Promise(process.nextTick);

    expect(libraryAppService.defaultAppName).toHaveBeenCalledWith('expense-reimbursement', 'b1-id');
    expect(page.deployApp).toHaveBeenCalledTimes(1);
  });

  it('loads the branches before it creates the app from the prompt', async () => {
    let finishLoading;
    stubBranchesInitialize(jest.fn(() => new Promise((resolve) => (finishLoading = resolve))));
    const page = build({ aiCookies: { tj_ai_prompt: 'a%20crm' } });
    page.handleAiOnboarding();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(page.createApp).not.toHaveBeenCalled();

    finishLoading();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(page.createApp).toHaveBeenCalledTimes(1);
  });

  it('does nothing on the workflow home page', () => {
    const page = build({ aiCookies: { tj_template_id: 'x' }, appType: 'workflow' });
    page.handleAiOnboarding();

    expect(page.setState).not.toHaveBeenCalled();
    expect(page.deployApp).not.toHaveBeenCalled();
    expect(page.eraseAIOnboardingRelatedCookies).not.toHaveBeenCalled();
  });

  it('tells the user when the template cannot be created because the app name is taken', async () => {
    const error = jest.spyOn(toast, 'error').mockImplementation(() => {});
    const page = build({ aiCookies: { tj_template_id: 'expense-reimbursement' } });
    page.deployApp.mockResolvedValue(false);
    page.handleAiOnboarding();

    await new Promise(process.nextTick);
    expect(error).toHaveBeenCalledWith('Could not create the app from the template. The app name is taken.');
  });

  it('closes the loading screen and erases the cookies when the active git branch is gone', async () => {
    jest.spyOn(toast, 'error').mockImplementation(() => {});
    const { actions } = useWorkspaceBranchesStore.getState();
    useWorkspaceBranchesStore.setState({
      currentBranch: { name: 'deleted-branch' },
      actions: { ...actions, checkBranchExistsOnRemote: jest.fn().mockResolvedValue(false) },
    });
    // the real deployApp runs here: that is where the branch check lives
    const page = build({ aiCookies: { tj_template_id: 'expense-reimbursement' }, realDeploy: true });
    await page.deployApp(new Event('deploy'), 'Expense reimbursement', { id: 'expense-reimbursement' });

    expect(page.setState).toHaveBeenCalledWith({ showAIOnboardingLoadingScreen: false });
    expect(page.eraseAIOnboardingRelatedCookies).toHaveBeenCalledTimes(1);
  });
});
