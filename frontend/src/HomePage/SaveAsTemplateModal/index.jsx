import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  InlineInfo,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui/Rocket';
import { cn } from '@/lib/utils';
import { appsService, customTemplateService } from '@/_services';
import { trackTemplateEvent } from '../TemplateLibraryModal/analytics';
import { buildSavePayload, pickDefaultVersionId, versionLabel } from './saveAsTemplate';

const MAX_NAME_LENGTH = 90;
const MAX_DESCRIPTION_LENGTH = 1000;

/**
 * Saves one version of an app as a custom template, either as a new template or by replacing an existing one.
 * Replacing keeps the template's id, handle and workspace; apps already created from it do not change.
 */
export default function SaveAsTemplateModal({ show, app, closeModal, darkMode, defaultVersionId }) {
  const appId = app?.appId || app?.id;
  // App names can be longer than template names
  const appName = (app?.name ?? '').slice(0, MAX_NAME_LENGTH);

  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [mode, setMode] = useState('new');
  const [templateId, setTemplateId] = useState('');
  const [versionId, setVersionId] = useState(defaultVersionId);
  const [name, setName] = useState(appName);
  const [description, setDescription] = useState('');
  const [includeTjdb, setIncludeTjdb] = useState(true);
  const [confirmedReplace, setConfirmedReplace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warnings, setWarnings] = useState(null);

  useEffect(() => {
    if (!show || !appId) return;
    let cancelled = false;
    setLoading(true);
    // Only the versions are needed to save a new template, so a failed template list must not block the dialog
    Promise.all([
      appsService.getVersions(appId),
      customTemplateService.list().catch((error) => {
        console.error('Error loading custom templates:', error);
        return { custom_templates: [] };
      }),
    ])
      .then(([versionResult, templateResult]) => {
        if (cancelled) return;
        const loadedVersions = versionResult?.versions ?? [];
        setVersions(loadedVersions);
        setVersionId((current) => current ?? pickDefaultVersionId(loadedVersions, app?.current_version_id));
        setTemplates(templateResult?.custom_templates ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        toast.error('Could not load the app versions.', { position: 'top-center' });
        closeModal();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, appId]);

  const selectedTemplate = useMemo(() => templates.find((t) => t.id === templateId), [templates, templateId]);

  const chooseTemplate = (id) => {
    setTemplateId(id);
    const template = templates.find((t) => t.id === id);
    if (template) {
      setName(template.name);
      setDescription(template.description ?? '');
    }
    setConfirmedReplace(false);
  };

  const switchMode = (next) => {
    setMode(next);
    setConfirmedReplace(false);
    if (next === 'new') {
      // The picked template's name and description belong to that template, not to a new one
      if (templateId) {
        setName(appName);
        setDescription('');
      }
      setTemplateId('');
    }
  };

  // The list is portalled outside the dialog: it needs the theme again, and a layer above dialogs (z-index 1050)
  const selectContentClass = cn('tw-z-[1060]', { 'dark-theme theme-dark': darkMode });

  const trimmedName = name.trim();
  const canSubmit =
    !!versionId &&
    !!trimmedName &&
    trimmedName.length <= MAX_NAME_LENGTH &&
    !saving &&
    (mode === 'new' || (!!selectedTemplate && confirmedReplace));

  const save = async () => {
    setSaving(true);
    try {
      const payload = buildSavePayload({ mode, appId, versionId, name, description, includeTjdb });
      const result =
        mode === 'new'
          ? await customTemplateService.create(payload)
          : await customTemplateService.update(templateId, payload);
      toast.success(mode === 'new' ? 'Template saved' : 'Template updated', { position: 'top-center' });
      trackTemplateEvent(mode === 'new' ? 'save_custom_template' : 'update_custom_template', {
        include_tjdb_schema: includeTjdb,
        has_secret_warnings: !!result?.warnings?.length,
      });
      if (result?.warnings?.length) setWarnings(result.warnings);
      else closeModal();
    } catch (error) {
      toast.error(error?.error || error?.message || 'Could not save the template', { position: 'top-center' });
    }
    setSaving(false);
  };

  return (
    <Dialog open={!!show} onOpenChange={(open) => !open && closeModal()}>
      <DialogContent size="large" className={cn({ 'dark-theme theme-dark': darkMode })}>
        <DialogHeader>
          <DialogTitle data-cy="save-as-template-header">Save as template</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {warnings ? (
            <div className="tw-flex tw-flex-col tw-gap-3" data-cy="template-secret-warnings">
              <InlineInfo
                type="warning"
                variant="filled"
                title="The template was saved, but some values look like hard-coded secrets"
                description="They are copied into every app created from this template. Replace them with workspace constants or secrets, then update the template."
              />
              <ul className="tw-m-0 tw-flex tw-flex-col tw-gap-1 tw-pl-5 tw-font-body-default tw-text-text-default">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="tw-flex tw-flex-col tw-gap-5">
              <RadioGroup value={mode} onValueChange={switchMode} className="tw-flex tw-gap-6" aria-label="Save mode">
                <div className="tw-flex tw-items-center tw-gap-2">
                  <RadioGroupItem value="new" id="save-mode-new" />
                  <Label htmlFor="save-mode-new">Save as new template</Label>
                </div>
                <div className="tw-flex tw-items-center tw-gap-2">
                  <RadioGroupItem value="update" id="save-mode-update" disabled={!templates.length && !loading} />
                  <Label htmlFor="save-mode-update">Update existing template</Label>
                </div>
              </RadioGroup>

              {mode === 'update' && (
                <div className="tw-flex tw-flex-col tw-gap-2">
                  <Label htmlFor="save-template-target">Template to replace</Label>
                  <Select value={templateId} onValueChange={chooseTemplate}>
                    <SelectTrigger id="save-template-target" data-cy="template-to-update-select">
                      <SelectValue placeholder="Select a template" />
                    </SelectTrigger>
                    <SelectContent className={selectContentClass}>
                      {templates.map((template) => (
                        <SelectItem key={template.id} value={template.id}>
                          {template.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="tw-flex tw-flex-col tw-gap-2">
                <Label htmlFor="save-template-name">Name</Label>
                <Input
                  id="save-template-name"
                  value={name}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(e) => setName(e.target.value)}
                  data-cy="template-name-input"
                />
              </div>
              <div className="tw-flex tw-flex-col tw-gap-2">
                <Label htmlFor="save-template-description">Description</Label>
                <Textarea
                  id="save-template-description"
                  value={description}
                  maxLength={MAX_DESCRIPTION_LENGTH}
                  onChange={(e) => setDescription(e.target.value)}
                  data-cy="template-description-input"
                />
              </div>
              <div className="tw-flex tw-flex-col tw-gap-2">
                <Label htmlFor="save-template-version">Version to save</Label>
                <Select value={versionId ?? ''} onValueChange={setVersionId} disabled={loading}>
                  <SelectTrigger id="save-template-version" data-cy="template-version-select">
                    <SelectValue placeholder={loading ? 'Loading versions…' : 'Select a version'} />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {versions.map((version) => (
                      <SelectItem key={version.id} value={version.id}>
                        {versionLabel(version)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="tw-flex tw-items-center tw-gap-2">
                <Checkbox
                  id="save-template-tjdb"
                  checked={includeTjdb}
                  onCheckedChange={(checked) => setIncludeTjdb(checked === true)}
                />
                <Label htmlFor="save-template-tjdb">Include ToolJet Database tables (structure only, no rows)</Label>
              </div>

              {mode === 'update' && (
                <div className="tw-flex tw-flex-col tw-gap-3">
                  <InlineInfo
                    type="warning"
                    variant="filled"
                    title="This replaces the template for everyone. Apps already created from it won’t change."
                  />
                  <div className="tw-flex tw-items-center tw-gap-2">
                    <Checkbox
                      id="save-template-confirm"
                      checked={confirmedReplace}
                      onCheckedChange={(checked) => setConfirmedReplace(checked === true)}
                    />
                    <Label htmlFor="save-template-confirm">I understand the old contents can’t be restored</Label>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          {warnings ? (
            <Button onClick={closeModal} data-cy="template-warnings-done">
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={closeModal}>
                Cancel
              </Button>
              <Button onClick={save} disabled={!canSubmit} loading={saving} data-cy="save-template-button">
                {mode === 'new' ? 'Save template' : 'Replace template'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
