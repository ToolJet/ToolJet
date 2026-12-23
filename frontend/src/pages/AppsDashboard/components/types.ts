import type { HTMLAttributes, ReactNode } from 'react';

import type { ButtonProps } from '@/components/ui/Button/Button';
import type { DialogContentProps } from '@/components/ui/Rocket/Dialog/Dialog';

import type { TAppType } from '../helper';
import type { ItemKindWithDetails } from '../types';

interface DashboardCardBaseProps {
  /** Shown at rest; replaced by the action row on hover or focus. */
  icon: ReactNode;
  /** Left-aligned action; the rest of the row is right-aligned. */
  startAction?: ReactNode;
  endAction: ReactNode;
  appType: TAppType;
  pinned?: boolean;
  /** Folder the app sits in, shown as a tag after its name. */
  folderName?: string;
  isUnsynced?: boolean;
}

export type DashboardCardProps = DashboardCardBaseProps & ItemKindWithDetails;

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

export interface ActionDialogButtonProps extends ButtonProps {
  label?: ReactNode;
  'data-cy'?: string;
}

export interface ActionDialogSubmitAction extends ButtonProps {
  label: ReactNode;
  'data-cy'?: string;
}

export interface ActionDialogClasses {
  dialogContent?: string;
  dialogBody?: string;
  dialogFooter?: string;
}

interface ActionDialogBaseProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  open: boolean;
  handleOpenChange?: (open: boolean) => void;
  title?: string | null;
  titleIcon?: ReactNode;
  classes?: ActionDialogClasses | null;
  modality?: boolean;
  showCloseButton?: boolean;
  showCancelButton?: boolean;
  /** Forwarded to the dialog content, e.g. `onOpenAutoFocus`; use `classes.dialogContent` for styling. */
  dialogContentProps?: Omit<DialogContentProps, 'children' | 'className'>;
}

interface ActionDialogWithFooterProps extends ActionDialogBaseProps {
  hasFooter?: boolean;
  /** `label` replaces the default "Cancel" text; the rest goes to the button. */
  cancelBtnProps?: ActionDialogButtonProps;
  /** Replaces the Cancel button on the left of the footer, e.g. a usage indicator. */
  footerStart?: ReactNode;
  submitActions: ActionDialogSubmitAction[];
}

interface ActionDialogWithoutFooterProps extends ActionDialogBaseProps {
  hasFooter: boolean;
  cancelBtnProps?: never;
  footerStart?: never;
  submitActions?: never;
}

// Remaining props are forwarded to the dialog body.
export type ActionDialogProps = ActionDialogWithFooterProps | ActionDialogWithoutFooterProps;
