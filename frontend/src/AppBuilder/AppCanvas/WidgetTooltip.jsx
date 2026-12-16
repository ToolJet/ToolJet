import React from 'react';
import PropTypes from 'prop-types';
import cx from 'classnames';
import { sanitizeAppHtml } from '@/AppBuilder/_helpers/appHtml';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/Rocket/Tooltip/Tooltip';
import './WidgetTooltip.scss';

export const TOOLTIP_FORMATS = ['plainText', 'markdown', 'html'];
const DEFAULT_FORMAT = 'plainText';
// setTimeout's largest delay. A widget with no tooltip keeps its Tooltip (dropping the wrapper would remount the widget
// when a bound tooltip turns on) but must never open it: an opened Tooltip, even an empty one, closes every other, and a
// hover over a child reaches its parent's trigger too, so a List view row's or Kanban card's empty tooltip shut the
// tooltip of the button inside it a moment after it showed.
const NEVER_OPEN_DELAY = 2 ** 31 - 1;
const MARKDOWN_REMARK_PLUGINS = [remarkGfm];

// The tooltip's surface, whatever its format. HTML once drew on no surface at all (transparent, no padding) in the
// tooltip's white text, so a plain HTML tooltip was barely visible; it now sits on the same surface as text, and its
// own markup can still colour its parts.
const THEMED_CLASSES = [
  'tw-rounded-md',
  'tw-p-[6px]',
  'tw-text-text-tooltip',
  'tw-leading-normal',
  'tw-shadow-none',
].join(' ');

const TooltipBody = ({ content, format }) => {
  if (format === 'html') {
    return <div className="widget-tooltip-html" dangerouslySetInnerHTML={{ __html: sanitizeAppHtml(content) }} />;
  }
  if (format === 'markdown') {
    return (
      <div className="widget-tooltip-markdown [&>*:first-child]:tw-mt-0 [&>*:last-child]:tw-mb-0">
        <Markdown remarkPlugins={MARKDOWN_REMARK_PLUGINS}>{content}</Markdown>
      </div>
    );
  }
  return <span className="tw-whitespace-pre-wrap">{content}</span>;
};

TooltipBody.propTypes = {
  content: PropTypes.string.isRequired,
  format: PropTypes.oneOf(TOOLTIP_FORMATS).isRequired,
};

const WidgetTooltip = ({
  content,
  format = DEFAULT_FORMAT,
  show = true,
  children,
  delayDuration = 500,
  darkMode = false,
  open,
  onOpenChange,
}) => {
  const trimmed = typeof content === 'string' ? content.trim() : '';
  const shouldShowTooltip = show && !!trimmed;

  const resolvedFormat = TOOLTIP_FORMATS.includes(format) ? format : DEFAULT_FORMAT;

  const themeClass = darkMode ? 'dark-theme theme-dark' : '';

  return (
    <TooltipProvider delayDuration={shouldShowTooltip ? delayDuration : NEVER_OPEN_DELAY}>
      <Tooltip open={open} onOpenChange={onOpenChange}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        {shouldShowTooltip && (
          <TooltipContent
            side="top"
            align="start"
            sideOffset={2}
            showArrow={false}
            data-cy="widget-tooltip"
            style={{ maxWidth: 'var(--radix-tooltip-trigger-width)' }}
            className={cx(THEMED_CLASSES, themeClass)}
          >
            <TooltipBody content={trimmed} format={resolvedFormat} />
          </TooltipContent>
        )}
      </Tooltip>
    </TooltipProvider>
  );
};

WidgetTooltip.propTypes = {
  content: PropTypes.string,
  format: PropTypes.oneOf(TOOLTIP_FORMATS),
  show: PropTypes.bool,
  delayDuration: PropTypes.number,
  darkMode: PropTypes.bool,
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
  children: PropTypes.node,
};

export default WidgetTooltip;
