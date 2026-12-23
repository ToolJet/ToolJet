import React, { forwardRef } from 'react';
import PropTypes from 'prop-types';
import { cn } from '@/lib/utils';
import Loader from '@/components/ui/utilComponents/loader';
import SolidIcon from '@/_ui/Icon/SolidIcons';
// eslint-disable-next-line import/no-unresolved
import { Slot } from '@radix-ui/react-slot';
// eslint-disable-next-line import/no-unresolved
import { cva } from 'class-variance-authority';
// eslint-disable-next-line import/no-unresolved
import { DynamicIcon } from 'lucide-react/dynamic.mjs';
import './Button.scss';
import { getDefaultIconFillColor, defaultButtonFillColour, getIconSize, getLucideIconSize } from './ButtonUtils.jsx';

/** @typedef {import('./Button.types').ButtonProps} ButtonProps */

/** @type {import('./Button.types').ButtonVariantsFn} */
const buttonVariants = cva(
  'tw-flex tw-justify-center tw-items-center tw-font-medium tw-whitespace-nowrap tw-transition-colors focus-visible:tw-outline-none tw-disabled:tw-pointer-events-none tw-disabled:tw-opacity-50',
  {
    variants: {
      variant: {
        primary: `
          tw-text-text-on-solid tw-bg-button-primary hover:tw-bg-button-primary-hover
          active:tw-bg-button-primary-pressed active:tw-border-border-accent-strong
          disabled:tw-bg-button-primary-disabled tw-border-none
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        secondary: `
          tw-text-text-default tw-border tw-border-solid tw-border-border-accent-weak
          tw-bg-button-secondary hover:tw-border-border-accent-strong
          hover:tw-bg-button-secondary-hover active:tw-bg-button-secondary-pressed
          active:tw-border-border-accent-strong 
          disabled:tw-border-border-default 
          disabled:tw-bg-button-secondary-disabled disabled:tw-text-text-disabled  
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        outline: `
          tw-text-text-default tw-border tw-border-solid tw-border-border-default
          tw-bg-button-secondary hover:tw-border-border-default
          hover:tw-bg-button-outline-hover active:tw-bg-button-outline-pressed
          active:tw-border-border-strong 
          disabled:tw-border-border-default 
          disabled:tw-bg-button-outline-disabled disabled:tw-text-text-disabled 
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        ghost: `
          tw-border-none tw-text-text-default tw-bg-[#ffffff00] hover:tw-bg-button-outline-hover
          active:tw-bg-button-outline-pressed focus-visible:tw-bg-button-outline disabled:tw-bg-transparent
          tw-disabled:tw-text-text-disabled focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background`,
        ghostBrand: `
          tw-border-none tw-text-text-accent tw-bg-[#ffffff00] hover:tw-bg-button-secondary-hover
          active:tw-bg-button-secondary-pressed focus-visible:tw-bg-button-outline
          tw-disabled:tw-text-text-disabled focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background`,
        dangerPrimary: `
          tw-text-text-on-solid tw-bg-button-danger-primary hover:tw-bg-button-danger-primary-hover
          active:tw-bg-button-danger-primary-pressed disabled:tw-bg-button-danger-primary-disabled
          tw-border-none focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        warningPrimary: `
          tw-text-text-on-solid tw-bg-background-warning-strong hover:tw-bg-button-warning-primary-hover
          active:tw-bg-button-warning-primary-pressed disabled:tw-bg-button-warning-primary-disabled
          disabled:tw-text-text-disabled-on-solid tw-border-none
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        warningSecondary: `
          tw-text-text-default tw-border tw-border-solid tw-border-border-warning-weak
          tw-bg-button-secondary hover:tw-border-border-warning-strong
          hover:tw-bg-button-warning-secondary-hover
          active:tw-border-border-warning-strong active:tw-bg-button-warning-secondary-pressed
          disabled:tw-text-text-disabled disabled:tw-border-border-default
          disabled:tw-bg-button-secondary-disabled
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
        dangerSecondary: `
          tw-text-text-default tw-border tw-border-solid tw-border-border-danger-weak
          tw-bg-button-secondary hover:tw-border-border-danger-strong
          hover:tw-bg-button-danger-secondary-hover
          active:tw-border-border-danger-strong active:tw-bg-button-danger-secondary-pressed
          tw-disabled:tw-text-text-disabled tw-disabled:tw-border-border-default 
          tw-disabled:tw-bg-button-danger-secondary-disabled
          focus-visible:tw-ring-2 focus-visible:tw-ring-[var(--interactive-focus-outline)] focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-background tw-shadow-[0px_1px_0px_0px_rgba(0,0,0,0.10)]`,
      },
      size: {
        large: 'tw-h-[40px] tw-gap-[8px] tw-py-[10px] tw-rounded-[8px] tw-text-lg',
        default: 'tw-h-[32px] tw-gap-[6px] tw-py-[7px] tw-rounded-[6px] tw-text-base',
        medium: 'tw-h-[28px] tw-gap-[6px] tw-py-[5px] tw-rounded-[6px] tw-text-base',
        small: 'tw-h-[20px] tw-gap-[4px] tw-py-[2px] tw-rounded-[6px] tw-text-sm',
      },
      iconOnly: {
        true: '',
        false: '',
      },
    },
    //this part will be updated/improved
    compoundVariants: [
      {
        iconOnly: true,
        size: 'large',
        className: 'tw-w-[40px] tw-px-[10px]',
      },
      {
        iconOnly: true,
        size: 'default',
        className: 'tw-w-[32px] tw-px-[7px]',
      },
      {
        iconOnly: true,
        size: 'medium',
        className: 'tw-w-[28px] tw-px-[5px]',
      },
      {
        iconOnly: true,
        size: 'small',
        className: 'tw-w-[20px] tw-px-[2px]',
      },
      {
        iconOnly: false,
        size: 'large',
        className: 'tw-px-[20px]',
      },
      {
        iconOnly: false,
        size: 'default',
        className: 'tw-px-[12px]',
      },
      {
        iconOnly: false,
        size: 'medium',
        className: 'tw-px-[10px]',
      },
      {
        iconOnly: false,
        size: 'small',
        className: 'tw-px-[8px]',
      },
    ],
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  }
);

/** @type {import('./Button.types').ButtonComponent} */
const Button = forwardRef(
  (
    {
      className,
      variant = 'primary',
      size = 'default',
      leadingIcon,
      trailingIcon,
      isLoading,
      disabled,
      asChild = false,
      fill = '',
      iconOnly = false, // as normal button and icon have diff styles make sure to pass it as truw when icon only button is used
      loaderText = null,
      isLucid = false, // Use Lucide icons instead of SolidIcon
      component = 'button',
      ...props
    },
    ref
  ) => {
    const iconFillColor =
      !defaultButtonFillColour.includes(fill) && fill ? fill : getDefaultIconFillColor(variant, iconOnly);

    const Comp = asChild ? Slot : component;
    const iconSize = isLucid ? getLucideIconSize(size) : getIconSize(size);

    const leadingIconElement = leadingIcon && (
      <div className="tw-flex tw-justify-center tw-items-center" style={{ width: iconSize, height: iconSize }}>
        {isLucid ? (
          <DynamicIcon name={leadingIcon} size={iconSize} color={iconFillColor} />
        ) : (
          <SolidIcon name={leadingIcon} fill={iconFillColor} />
        )}
      </div>
    );
    const trailingIconElement = trailingIcon && (
      <div className="tw-flex tw-justify-center tw-items-center" style={{ width: iconSize, height: iconSize }}>
        {isLucid ? (
          <DynamicIcon name={trailingIcon} size={iconSize} color={iconFillColor} />
        ) : (
          <SolidIcon name={trailingIcon} fill={iconFillColor} />
        )}
      </div>
    );

    const renderLoader = () => {
      if (loaderText) {
        return (
          <div className="tw-flex tw-justify-center tw-items-center tw-gap-1.5">
            <Loader color={iconFillColor} width={getIconSize(size)} position="relative" />
            <span>{loaderText}</span>
          </div>
        );
      }
      return (
        <div className="tw-flex tw-justify-center tw-items-center">
          <Loader color={iconFillColor} width={getIconSize(size)} />
          <span className="tw-invisible">{props.children}</span>
        </div>
      );
    };

    // Add pressed class if aria-selected is true
    const pressed = props['aria-selected'] === true;
    const buttonClassName = cn(buttonVariants({ variant, size, iconOnly, className }), { 'tw-pressed': pressed });

    return (
      <Comp className={buttonClassName} ref={ref} disabled={disabled} {...props}>
        {isLoading ? (
          renderLoader()
        ) : (
          <>
            {leadingIconElement}
            {props.children}
            {trailingIconElement}
          </>
        )}
      </Comp>
    );
  }
);
Button.displayName = 'Button'; //debugging purposes and helpful in React Developer Tools

Button.propTypes = {
  className: PropTypes.string,
  variant: PropTypes.oneOf([
    'primary',
    'secondary',
    'outline',
    'ghost',
    'ghostBrand',
    'dangerPrimary',
    'warningPrimary',
    'warningSecondary',
    'dangerSecondary',
  ]),
  size: PropTypes.oneOf(['large', 'default', 'medium', 'small']),
  isLoading: PropTypes.bool,
  iconOnly: PropTypes.bool,
  disabled: PropTypes.bool,
  asChild: PropTypes.bool,
  fill: PropTypes.string,
  leadingIcon: PropTypes.string,
  trailingIcon: PropTypes.string,
  isLucid: PropTypes.bool,
};

Button.defaultProps = {
  className: '',
  variant: 'primary',
  size: 'default',
  isLoading: false,
  disabled: false,
  asChild: false,
  iconOnly: false,
  fill: '',
  leadingIcon: '',
  trailingIcon: '',
  isLucid: false,
};

export { Button, buttonVariants };
