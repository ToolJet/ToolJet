import DOMPurify from 'dompurify';
import useStore from '@/AppBuilder/_stores/store';

/*
  Sanitising for HTML an app renders (Table HTML/Text/Markdown cells, Key-Value fields, ReorderableList and
  PopoverMenu options, tooltips, Text in HTML mode, the HTML widget).

  Apps created from now on are saved with `stripHtmlStyleTags: true` in their global settings and render HTML
  content without <style> blocks. Apps saved before the flag existed keep them, so they look as they always
  did. Inline style attributes are kept either way. The flag is the canvas app's: an embedded module follows
  the app it is placed in.
*/

export const appStripsHtmlStyleTags = () =>
  useStore.getState().getGlobalSettings?.('canvas')?.stripHtmlStyleTags === true;

/** DOMPurify config with the app's style policy added to the caller's own. */
export const withAppHtmlStylePolicy = (config = {}) =>
  appStripsHtmlStyleTags() ? { ...config, FORBID_TAGS: [...(config.FORBID_TAGS ?? []), 'style'] } : config;

export const sanitizeAppHtml = (html, config) => DOMPurify.sanitize(html, withAppHtmlStylePolicy(config));
