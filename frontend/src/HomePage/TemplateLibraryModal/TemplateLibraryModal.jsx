import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/Rocket';
import { cn } from '@/lib/utils';
import { customTemplateService, libraryAppService } from '@/_services';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import GalleryView from './GalleryView';
import TemplateDetailsView, { TemplateBreadcrumb } from './TemplateDetailsView';
import { trackTemplateEvent } from './analytics';
import { mergeTemplates, scopeLabel } from './customTemplates';

export default function TemplateLibraryModal(props) {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState([]);
  const [categoryTitles, setCategoryTitles] = useState({});
  const [loadStatus, setLoadStatus] = useState('loading'); // 'loading' | 'loaded' | 'error'
  const builtInRef = useRef(null);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const galleryScrollRef = useRef(null);
  const galleryScrollTop = useRef(0);
  const detailsOpenedAt = useRef(0);

  const { currentBranch, orgGitConfig } = useWorkspaceBranchesStore((state) => ({
    currentBranch: state.currentBranch,
    orgGitConfig: state.orgGitConfig,
  }));
  const isOnDefaultBranch =
    (orgGitConfig?.is_branching_enabled || orgGitConfig?.isBranchingEnabled) &&
    (currentBranch?.is_default || currentBranch?.isDefault);

  const loadTemplates = useCallback(() => {
    // The manifest list is large and does not change while the page is open, so it is fetched once
    if (!builtInRef.current) setLoadStatus('loading');
    // Custom templates are optional: if they fail to load the built-in gallery still works
    Promise.all([
      builtInRef.current ?? libraryAppService.templateManifests(),
      customTemplateService.list().catch((error) => {
        console.error('Error loading custom templates:', error);
        return { custom_templates: [] };
      }),
    ])
      .then(([builtIn, custom]) => {
        builtInRef.current = builtIn;
        setTemplates(mergeTemplates(builtIn?.template_app_manifests ?? [], custom?.custom_templates ?? []));
        setCategoryTitles(builtIn?.categories ?? {});
        setLoadStatus('loaded');
      })
      .catch(() => setLoadStatus('error'));
  }, []);

  // Loaded on open, not on every dashboard load; each open picks up templates saved since the last one
  useEffect(() => {
    if (props.show) loadTemplates();
  }, [props.show, loadTemplates]);

  // Reopening the modal always starts on the grid, whoever closed it
  useEffect(() => {
    if (!props.show) setSelectedTemplate(null);
  }, [props.show]);

  // The gallery stays mounted while details are open; restore its scroll position on the way back
  useLayoutEffect(() => {
    if (!selectedTemplate && galleryScrollRef.current) galleryScrollRef.current.scrollTop = galleryScrollTop.current;
  }, [selectedTemplate]);

  const categoryTitle = (template) =>
    template.isCustom ? scopeLabel(template.scope) : categoryTitles[template.category] || template.category;

  const openDetails = (template) => {
    galleryScrollTop.current = galleryScrollRef.current?.scrollTop ?? 0;
    detailsOpenedAt.current = Date.now();
    trackTemplateEvent('click_template_name', {
      template_category_id: template.category ?? `custom-${template.scope}`,
      template_name: template.name,
    });
    setSelectedTemplate(template);
  };

  const backToGallery = () => {
    trackTemplateEvent('template_details_back', {
      template_name: selectedTemplate?.name,
      seconds_on_details: Math.round((Date.now() - detailsOpenedAt.current) / 1000),
    });
    setSelectedTemplate(null);
  };

  const close = () => {
    setSelectedTemplate(null);
    props.onCloseButtonClick();
  };

  const deleteCustomTemplate = async () => {
    const template = selectedTemplate;
    try {
      await customTemplateService.remove(template.id);
      toast.success(`Deleted template “${template.name}”`, { position: 'top-center' });
      trackTemplateEvent('delete_custom_template', { template_name: template.name });
      setSelectedTemplate(null);
      loadTemplates();
    } catch (error) {
      toast.error(error?.error || error?.message || 'Could not delete the template', { position: 'top-center' });
    }
  };

  const createFromTemplate = () => {
    if (isOnDefaultBranch) {
      toast.error('Master is locked. Create a branch to create an app from template.', { position: 'top-center' });
      return;
    }
    const template = selectedTemplate;
    trackTemplateEvent('create_application_from_template', {
      template_category_id: template.category ?? `custom-${template.scope}`,
      template_name: template.name,
      is_custom_template: !!template.isCustom,
      button_name: 'create_application_from_template',
      previous_action_button_name: props.fromButton,
    });
    close();
    props.openCreateAppFromTemplateModal(template);
  };

  return (
    <Dialog open={!!props.show} onOpenChange={(open) => !open && close()}>
      <DialogContent
        size="extraLarge"
        className={cn('tw-h-[85vh] tw-max-w-[1200px]', { 'dark-theme theme-dark': props.darkMode })}
      >
        <DialogHeader>
          {selectedTemplate ? (
            <>
              <DialogTitle className="tw-sr-only">{selectedTemplate.name}</DialogTitle>
              <TemplateBreadcrumb template={selectedTemplate} onBack={backToGallery} />
            </>
          ) : (
            <DialogTitle data-cy="select-template-header">
              {t('homePage.templateLibraryModal.select', 'Select template')}
            </DialogTitle>
          )}
        </DialogHeader>
        <DialogBody noPadding>
          <div className={selectedTemplate ? 'tw-hidden' : 'tw-h-full'}>
            <GalleryView
              ref={galleryScrollRef}
              templates={templates}
              loadStatus={loadStatus}
              onRetry={loadTemplates}
              categoryTitles={categoryTitles}
              onOpen={openDetails}
            />
          </div>
          {selectedTemplate && (
            <TemplateDetailsView
              template={selectedTemplate}
              categoryTitle={categoryTitle(selectedTemplate)}
              darkMode={props.darkMode}
              onCreate={createFromTemplate}
              createDisabled={props.appCreationDisabled}
              onDelete={selectedTemplate.isCustom && selectedTemplate.canManage ? deleteCustomTemplate : undefined}
            />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
