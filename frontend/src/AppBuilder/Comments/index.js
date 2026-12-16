import * as ee from '@ee/modules/Comments/components';

// Comments are EE: without the enterprise module the canvas overlays render nothing. A direct import,
// like codeModeHooks, not withEditionSpecificComponent: the canvas loads before that helper's import
// chain has settled.
const Nothing = () => null;

export const CommentsOverlay = ee.CommentsOverlay ?? Nothing;
export const CodeCommentsOverlay = ee.CodeCommentsOverlay ?? Nothing;
export const PreviewCommentsButton = ee.PreviewCommentsButton ?? Nothing;
export const PreviewCommentsPanel = ee.PreviewCommentsPanel ?? Nothing;
export const PREVIEW_COMMENTS_PANEL_WIDTH = ee.PREVIEW_COMMENTS_PANEL_WIDTH ?? 0;
