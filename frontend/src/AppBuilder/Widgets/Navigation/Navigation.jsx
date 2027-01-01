import React, { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';
import cx from 'classnames';
import TablerIcon from '@/_ui/Icon/TablerIcon';
import { useBatchedUpdateEffectArray } from '@/_hooks/useBatchedUpdateEffectArray';
import { useDynamicHeight } from '@/_hooks/useDynamicHeight';
import { useHeightObserver } from '@/_hooks/useHeightObserver';
import { NavigationMenu, NavigationMenuList, NavigationMenuItem } from '@/components/ui/navigation-menu';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ToolTip } from '@/_components';
import OverflowTooltip from '@/_components/OverflowTooltip';
import { useCalculateOverflow } from './hooks/useCalculateOverflow';
import {
  findItemById,
  findParentGroup,
  isItemVisible,
  isItemDisabled,
  toDisplayText,
  isGroupVisible,
  isMenuItemVisible,
  updateItemById,
  parseStyleDimension,
} from './utils';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { NO_OF_GRIDS } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import './navigation.scss';
import { isDynamicHeightActive } from '@/AppBuilder/_stores/dynamicHeight/flags';

// max length for label and caption
const NAV_TEXT_MAX_LENGTH = 25;

// Render individual nav item - uses tj-list-item class like page navigation
const RenderNavItem = ({ item, isSelected, onItemClick, displayStyle, orientation, isNested }) => {
  if (!isItemVisible(item)) return null;

  const isDisabled = isItemDisabled(item);

  const showIcon = displayStyle !== 'textOnly' && item.iconVisibility !== false;
  const showLabel = displayStyle !== 'iconOnly';

  const iconColor = isSelected ? 'var(--selected-nav-item-icon-color)' : 'var(--nav-item-icon-color)';

  const isHorizontalTopLevel = orientation === 'horizontal' && !isNested;
  const showInlineCaption = !isHorizontalTopLevel && !!item.caption;
  const showTooltip = isHorizontalTopLevel && !!item.caption;

  const buttonEl = (
    <button
      type="button"
      className={cx('tj-list-item', {
        'tj-list-item-selected': isSelected,
        'tj-list-item-disabled': isDisabled,
      })}
      onClick={() => !isDisabled && onItemClick(item)}
      disabled={isDisabled}
      aria-label={item.label}
      data-cy={`nav-item-${item.id}`}
    >
      {showIcon && (
        <div className="custom-icon" data-cy={`nav-icon-${item.id}`}>
          <TablerIcon
            iconName={item.icon?.value || item.icon}
            fallbackIcon="IconFile"
            color={iconColor}
            style={{
              width: '16px',
              height: '16px',
              color: iconColor,
              stroke: iconColor,
            }}
          />
        </div>
      )}
      {showLabel && (
        <div className="nav-item-text">
          <OverflowTooltip
            childrenClassName="page-name"
            maxLetters={NAV_TEXT_MAX_LENGTH}
            data-cy={`nav-label-${item.id}`}
          >
            {toDisplayText(item.label)}
          </OverflowTooltip>
          {showInlineCaption ? (
            <OverflowTooltip childrenClassName="nav-item-caption" maxLetters={NAV_TEXT_MAX_LENGTH}>
              {toDisplayText(item.caption)}
            </OverflowTooltip>
          ) : null}
        </div>
      )}
    </button>
  );

  if (!showTooltip) return buttonEl;

  return (
    <ToolTip message={toDisplayText(item.caption)} placement="top">
      {buttonEl}
    </ToolTip>
  );
};

// Render nav group (collapsible) - uses page-group-wrapper class like page navigation
const RenderNavGroup = ({
  group,
  selectedItemId,
  onItemClick,
  styles,
  displayStyle,
  orientation,
  darkMode,
  childAlignment,
  popupThemeVars,
  isExpanded,
  onToggleExpand,
}) => {
  if (!isGroupVisible(group)) return null;

  const isDisabled = isItemDisabled(group);

  const showIcon = displayStyle !== 'textOnly' && group.iconVisibility !== false;
  const showLabel = displayStyle !== 'iconOnly';

  // Deduplicate children by ID
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const deduplicatedChildren = useMemo(() => {
    if (!group.children) return [];
    const seenIds = new Set();
    return group.children.filter((child) => {
      if (seenIds.has(child.id)) return false;
      seenIds.add(child.id);
      return true;
    });
  }, [group.children]);

  // Check if any child is selected
  const hasSelectedChild = deduplicatedChildren.some((child) => child.id === selectedItemId);

  const triggerBody = (
    <div className="group-info">
      {showIcon && (
        <div className="custom-icon">
          <TablerIcon
            iconName={group.icon?.value || group.icon}
            fallbackIcon="IconFolder"
            style={{
              width: '16px',
              height: '16px',
            }}
          />
        </div>
      )}
      {showLabel && (
        <OverflowTooltip childrenClassName="page-name" maxLetters={NAV_TEXT_MAX_LENGTH}>
          {toDisplayText(group.label)}
        </OverflowTooltip>
      )}
    </div>
  );

  if (orientation === 'horizontal') {
    const triggerButton = (
      <button
        type="button"
        className={cx('tw-group page-group-wrapper', {
          'page-group-selected': hasSelectedChild,
          'page-group-disabled': isDisabled,
        })}
        disabled={isDisabled}
        {...(isDisabled ? { 'data-state': 'closed' } : {})}
        aria-label={group.label}
        data-cy={`nav-group-${group.id}`}
      >
        {triggerBody}
        <TablerIcon
          iconName="IconChevronUp"
          size={16}
          className="nav-chevron cursor-pointer tw-flex-shrink-0 tw-transition tw-duration-200 group-data-[state=closed]:tw-rotate-180"
        />
      </button>
    );

    if (isDisabled) {
      return <NavigationMenuItem key={group.id}>{triggerButton}</NavigationMenuItem>;
    }

    return (
      <NavigationMenuItem key={group.id}>
        {/* modal={false}: default modal Radix menu disables page-wide pointer-events while open. */}
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>{triggerButton}</DropdownMenu.Trigger>
          {/* Portal escapes the widget's transformed wrapper for correct z-index/positioning. */}
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className={cx('page-menu-popup', childAlignment && `nav-subalign-${childAlignment}`, {
                'dark-theme': darkMode,
              })}
              style={popupThemeVars}
              sideOffset={6}
              align="start"
              collisionPadding={8}
            >
              {deduplicatedChildren.map((child) => (
                <RenderNavItem
                  key={child.id}
                  item={child}
                  isSelected={child.id === selectedItemId}
                  onItemClick={onItemClick}
                  styles={styles}
                  displayStyle={displayStyle}
                  orientation={orientation}
                  isNested={true}
                />
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </NavigationMenuItem>
    );
  }

  // For vertical orientation, use accordion-style expansion
  return (
    <div key={group.id} className={cx('accordion-item', { 'dark-theme': darkMode })} data-cy={`nav-group-${group.id}`}>
      <button
        type="button"
        className={cx('tw-group page-group-wrapper', {
          'page-group-selected': hasSelectedChild,
          'page-group-disabled': isDisabled,
        })}
        onClick={(e) => {
          e.stopPropagation();
          if (!isDisabled) onToggleExpand(group.id);
        }}
        disabled={isDisabled}
        data-state={isExpanded ? 'open' : 'closed'}
        aria-label={group.label}
        aria-expanded={isExpanded}
      >
        {triggerBody}
        <TablerIcon
          iconName="IconChevronUp"
          size={16}
          className="nav-chevron cursor-pointer tw-flex-shrink-0 tw-transition tw-duration-200 group-data-[state=closed]:tw-rotate-180"
        />
      </button>
      <div className={cx('accordion-body', { expanded: isExpanded, collapsed: !isExpanded })}>
        <div className={cx('accordion-content', childAlignment && `nav-subalign-${childAlignment}`)}>
          {deduplicatedChildren.map((child) => (
            <RenderNavItem
              key={child.id}
              item={child}
              isSelected={child.id === selectedItemId}
              onItemClick={onItemClick}
              styles={styles}
              displayStyle={displayStyle}
              orientation={orientation}
              isNested={true}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export const Navigation = function Navigation(props) {
  const {
    id,
    height,
    width,
    properties,
    styles,
    fireEvent,
    dataCy,
    setExposedVariable,
    setExposedVariables,
    darkMode,
    currentMode,
    currentLayout,
    subContainerIndex,
    componentType,
  } = props;

  const { loadingState, disabledState, visibility } = properties;

  const {
    orientation: orientationStyle,
    displayStyle: displayStyleStyle,
    navItemSize: navItemSizeStyle,
    horizontalAlignment: horizontalAlignmentStyle,
    verticalAlignment: verticalAlignmentStyle,
    subMenuAlignment,
    backgroundColor = 'var(--cc-surface1-surface)',
    borderColor = 'var(--cc-weak-border)',
    borderRadius = 8,
    padding = 8,
    unselectedTextColor,
    hoverPillBackgroundColor,
    pillBorderRadius = 6,
  } = styles || {};

  const orientation = orientationStyle ?? properties?.orientation;
  const displayStyle = displayStyleStyle ?? properties?.displayStyle;
  const navItemSize = navItemSizeStyle ?? properties?.navItemSize ?? 'equalWidth';
  const horizontalAlignment = horizontalAlignmentStyle ?? properties?.horizontalAlignment ?? 'left';
  const verticalAlignment = verticalAlignmentStyle ?? properties?.verticalAlignment ?? 'top';
  const childAlignment = subMenuAlignment;

  // Menu items — kept as local state so setItemVisibility/setItemDisable actions can mutate
  // individual items by id, while still resyncing when the definition changes (e.g. inspector edits)
  const [menuItems, setMenuItems] = useState(properties.menuItems || []);
  const menuItemsRef = useRef(menuItems);

  useEffect(() => {
    if (JSON.stringify(menuItemsRef.current) !== JSON.stringify(properties.menuItems)) {
      setMenuItems(properties.menuItems || []);
      menuItemsRef.current = properties.menuItems || [];
    }
  }, [properties.menuItems]);

  // Refs for overflow calculation
  const containerRef = useRef(null);
  const measurementContainerRef = useRef(null);

  // State
  const [selectedItemId, setSelectedItemId] = useState(null);
  const selectedItemRef = useRef(null);
  const selectItemRef = useRef(null);

  // Which groups are expanded (vertical/accordion mode). Manual header clicks toggle a
  // group independently; selecting an item collapses every group except the selected
  // item's parent (or all of them, if the selection is a top-level item) — see applySelection.
  const [expandedGroups, setExpandedGroups] = useState({});
  const toggleGroupExpanded = (groupId) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  // Local state bridge for exposed variables — allows both prop changes (sidebar)
  // and action calls (setVisibility/setLoading) to drive rendering
  const [exposedVariablesTemporaryState, setExposedVariablesTemporaryState] = useState({
    isLoading: loadingState,
    isVisible: visibility,
  });

  // ===== DYNAMIC HEIGHT =====
  const isDynamicHeightEnabled = isDynamicHeightActive(properties.dynamicHeight, currentMode);
  const heightChangeValue = useHeightObserver(containerRef, isDynamicHeightEnabled);

  useDynamicHeight({
    isDynamicHeightEnabled,
    id,
    height,
    value: heightChangeValue,
    currentLayout,
    width,
    visibility: exposedVariablesTemporaryState.isVisible,
    subContainerIndex,
    componentType,
  });

  const updateExposedVariablesState = (key, value) => {
    setExposedVariablesTemporaryState((prevState) => ({
      ...prevState,
      [key]: value,
    }));
  };

  // Deduplicate and filter visible menu items
  const visibleMenuItems = useMemo(() => {
    const seenIds = new Set();
    const deduplicatedItems = [];

    // First deduplicate by ID
    for (const item of menuItems) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        deduplicatedItems.push(item);
      }
    }

    // Then filter by visibility (a group also needs at least one visible child; disabled doesn't count against it)
    return deduplicatedItems.filter(isMenuItemVisible);
  }, [menuItems]);

  // Overflow calculation for horizontal orientation
  const links = useCalculateOverflow({
    containerRef,
    measurementContainerRef,
    visibleMenuItems,
    orientation,
    padding,
    width,
  });

  // Shared selection logic — updates exposed variables and ref
  const applySelection = (item) => {
    const parentGroup = findParentGroup(menuItems, item.id);

    const clickData = {
      id: item.id,
      label: item.label,
      groupId: parentGroup?.id || null,
      groupLabel: parentGroup?.label || null,
    };

    const previousSelected = selectedItemRef.current;
    selectedItemRef.current = clickData;

    setSelectedItemId(item.id);
    setExposedVariable('selectedItem', clickData);
    setExposedVariable('previousSelectedItem', previousSelected);

    // Collapse every other group; keep the selected item's own group (if any) open.
    // Selecting a top-level item collapses all groups.
    setExpandedGroups(() => {
      const next = {};
      menuItems.forEach((menuItem) => {
        if (menuItem.isGroup) next[menuItem.id] = menuItem.id === parentGroup?.id;
      });
      return next;
    });
  };

  // Handle item click
  const handleItemClick = (item) => {
    if (disabledState) return;
    applySelection(item);

    fireEvent('onNavigationItemClicked', { itemId: item.id });
  };

  // Actions
  const selectItem = (itemId) => {
    const item = findItemById(menuItems, itemId);
    if (item && !item.isGroup) {
      applySelection(item);
    }
  };

  // Keep ref in sync so the mount-time useEffect closure always calls the latest version
  selectItemRef.current = selectItem;

  // Effects for syncing exposed variables
  useBatchedUpdateEffectArray([
    {
      dep: loadingState,
      sideEffect: () => {
        setExposedVariable('isLoading', loadingState);
        updateExposedVariablesState('isLoading', loadingState);
      },
    },
    {
      dep: visibility,
      sideEffect: () => {
        setExposedVariable('isVisible', visibility);
        updateExposedVariablesState('isVisible', visibility);
      },
    },
    {
      dep: disabledState,
      sideEffect: () => {
        setExposedVariable('isDisabled', disabledState);
      },
    },
  ]);

  // Initialize exposed variables
  useEffect(() => {
    const exposedVariables = {
      selectedItem: null,
      previousSelectedItem: null,
      isDisabled: disabledState,
      isVisible: visibility,
      isLoading: loadingState,
      setDisable: async function (value) {
        setExposedVariable('isDisabled', !!value);
      },
      setVisibility: async function (value) {
        setExposedVariable('isVisible', !!value);
        updateExposedVariablesState('isVisible', !!value);
      },
      setLoading: async function (value) {
        setExposedVariable('isLoading', !!value);
        updateExposedVariablesState('isLoading', !!value);
      },
      selectItem: async function (itemId) {
        selectItemRef.current(itemId);
      },
      setItemVisibility: async function (itemId, value) {
        setMenuItems((prev) => updateItemById(prev, itemId, (item) => ({ ...item, visible: !value })));
      },
      setItemDisable: async function (itemId, value) {
        setMenuItems((prev) => updateItemById(prev, itemId, (item) => ({ ...item, disable: !!value })));
      },
    };

    setExposedVariables(exposedVariables);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nav item styles (CSS custom properties) - matches page navigation computedStyles
  const navItemStyles = useMemo(
    () => ({
      '--nav-item-label-color': unselectedTextColor || 'var(--text-placeholder, #6A727C)',
      '--nav-item-icon-color': styles.unselectedIconColor || 'var(--cc-default-icon, #6A727C)',
      '--selected-nav-item-label-color': styles.selectedTextColor || 'var(--cc-primary-text, #1B1F24)',
      '--selected-nav-item-icon-color': styles.selectedIconColor || 'var(--cc-default-icon, #6A727C)',
      '--hovered-nav-item-pill-bg': hoverPillBackgroundColor || 'var(--cc-surface2-surface, #F6F8FA)',
      '--selected-nav-item-pill-bg': styles.selectedPillBackgroundColor || 'var(--cc-appBackground-surface, #F6F6F6)',
      '--nav-item-pill-radius': `${pillBorderRadius}px`,
    }),
    [unselectedTextColor, styles, hoverPillBackgroundColor, pillBorderRadius]
  );

  // Map alignment values to CSS flex values
  const mapAlignment = (value) => {
    const map = { left: 'flex-start', center: 'center', right: 'flex-end', top: 'flex-start', bottom: 'flex-end' };
    return map[value] || 'flex-start';
  };

  // Map alignment values to Tailwind justify/align classes (needed because radix NavigationMenuList
  // uses tw-justify-center internally, and tailwind-merge in cn() resolves class conflicts)
  const justifyTwClass =
    {
      left: 'tw-justify-start',
      center: 'tw-justify-center',
      right: 'tw-justify-end',
    }[horizontalAlignment] || 'tw-justify-start';

  // In viewer mode, the canvasWidth state can be inflated beyond the actual #real-canvas width
  // (by the sidebar effect in AppCanvas), causing gridWidth and widget widths to be too large.
  // Fix: read real-canvas.clientWidth directly — HotkeyProvider constrains it with maxWidth,
  // so clientWidth reflects the true canvas width. Then cap the widget accordingly.
  const gridColumns = useStore(
    (state) => state.getComponentDefinition(id, 'canvas')?.layouts?.[state.currentLayout]?.width,
    shallow
  );

  // Below 3 grid columns the "More" button's fixed width no longer fits its label — show icon only.
  const isCompactMoreBtn = gridColumns != null && gridColumns < 3;

  const [viewerMaxWidth, setViewerMaxWidth] = useState(undefined);
  useLayoutEffect(() => {
    if (currentMode !== 'view' || orientation !== 'horizontal') {
      setViewerMaxWidth(undefined);
      return;
    }
    if (!gridColumns) return;

    const realCanvas = document.getElementById('real-canvas');
    if (!realCanvas || realCanvas.clientWidth <= 0) return;

    const expectedWidth = (realCanvas.clientWidth / NO_OF_GRIDS) * gridColumns;
    if (width > expectedWidth) {
      setViewerMaxWidth(Math.round(expectedWidth));
    } else {
      setViewerMaxWidth(undefined);
    }
  }, [currentMode, orientation, width, gridColumns]);

  // Container styles
  const containerStyle = useMemo(() => {
    const parsedPadding = parseStyleDimension(padding, 2);
    const parsedBorderRadius = parseStyleDimension(borderRadius, 8);
    const bgColor = backgroundColor || 'var(--cc-surface1-surface)';
    const bdrColor = borderColor || 'var(--cc-weak-border)';

    const isHorizontal = orientation === 'horizontal';

    return {
      display: exposedVariablesTemporaryState.isVisible ? 'flex' : 'none',
      flexDirection: isHorizontal ? 'row' : 'column',
      alignItems: isHorizontal ? mapAlignment(verticalAlignment) : undefined,
      width: '100%',
      height: isDynamicHeightEnabled ? 'auto' : '100%',
      ...(isDynamicHeightEnabled && { minHeight: height }),
      maxWidth: viewerMaxWidth ? `${viewerMaxWidth}px` : undefined,
      backgroundColor: bgColor,
      border: `1px solid ${bdrColor}`,
      borderRadius: `${parsedBorderRadius}px`,
      padding: `${parsedPadding}px`,
      boxSizing: 'border-box',
      overflow: isDynamicHeightEnabled ? 'visible' : orientation === 'horizontal' ? 'visible' : 'auto',
      '--nav-container-bg': bgColor,
      '--nav-container-border': bdrColor,
    };
  }, [
    exposedVariablesTemporaryState.isVisible,
    orientation,
    backgroundColor,
    borderColor,
    borderRadius,
    padding,
    verticalAlignment,
    viewerMaxWidth,
    isDynamicHeightEnabled,
    height,
  ]);

  // Theming CSS vars set on .navigation-widget don't inherit into the portaled popup content;
  // re-declare them here to pass as inline style on the popup.
  const popupThemeVars = useMemo(
    () => ({
      ...navItemStyles,
      '--nav-container-bg': containerStyle['--nav-container-bg'],
      '--nav-container-border': containerStyle['--nav-container-border'],
    }),
    [navItemStyles, containerStyle]
  );

  // Loading state
  if (exposedVariablesTemporaryState.isLoading) {
    return (
      <div
        className={cx('navigation-widget navigation-loading', { 'dark-theme': darkMode })}
        style={containerStyle}
        data-cy={dataCy}
      >
        <div className="navigation-spinner">
          <div className="spinner-border spinner-border-sm" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
        </div>
      </div>
    );
  }

  // Render content based on orientation
  const renderContent = () => {
    if (orientation === 'horizontal') {
      return (
        <NavigationMenu
          viewport={false}
          className={`navigation-horizontal-menu ${justifyTwClass}`}
          style={{ flex: navItemSize === 'equalWidth' ? '1' : 'none' }}
        >
          <NavigationMenuList
            className={`navigation-horizontal-list ${justifyTwClass} ${
              navItemSize === 'equalWidth' ? `nav-equal-width nav-align-${horizontalAlignment}` : ''
            }`}
            style={{ flex: navItemSize === 'equalWidth' ? '1' : 'none' }}
          >
            {links.visible.map((item) => {
              if (item.isGroup) {
                return (
                  <RenderNavGroup
                    key={item.id}
                    group={item}
                    selectedItemId={selectedItemId}
                    onItemClick={handleItemClick}
                    styles={styles}
                    displayStyle={displayStyle}
                    orientation={orientation}
                    darkMode={darkMode}
                    childAlignment={childAlignment}
                    popupThemeVars={popupThemeVars}
                  />
                );
              }
              return (
                <NavigationMenuItem key={item.id}>
                  <RenderNavItem
                    item={item}
                    isSelected={item.id === selectedItemId}
                    onItemClick={handleItemClick}
                    styles={styles}
                    displayStyle={displayStyle}
                    orientation={orientation}
                  />
                </NavigationMenuItem>
              );
            })}
            {/* align="end" keeps the dropdown's right edge aligned with the button. */}
            {links.overflow.length > 0 && (
              <NavigationMenuItem>
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      className={cx('more-pages-btn', { 'more-pages-btn-icon-only': isCompactMoreBtn })}
                      aria-label="More"
                    >
                      <TablerIcon iconName="IconDotsVertical" size={16} color="var(--nav-item-icon-color)" />
                      {!isCompactMoreBtn && 'More'}
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className={cx('page-menu-popup', { 'dark-theme': darkMode })}
                      style={{
                        ...popupThemeVars,
                        // Caps growth to Radix's available-height var so it never needs to flip sides.
                        maxHeight: 'min(75vh, var(--radix-dropdown-menu-content-available-height, 75vh))',
                        overflowY: 'auto',
                      }}
                      sideOffset={6}
                      align="end"
                      collisionPadding={8}
                    >
                      {links.overflow.map((item) => {
                        if (item.isGroup) {
                          return (
                            <RenderNavGroup
                              key={item.id}
                              group={item}
                              selectedItemId={selectedItemId}
                              onItemClick={handleItemClick}
                              styles={styles}
                              displayStyle={displayStyle}
                              orientation="vertical"
                              darkMode={darkMode}
                              isInOverflow={true}
                              childAlignment={childAlignment}
                              isExpanded={!!expandedGroups[item.id]}
                              onToggleExpand={toggleGroupExpanded}
                            />
                          );
                        }
                        return (
                          <RenderNavItem
                            key={item.id}
                            item={item}
                            isSelected={item.id === selectedItemId}
                            onItemClick={handleItemClick}
                            styles={styles}
                            displayStyle={displayStyle}
                            orientation="vertical"
                            isInOverflow={true}
                          />
                        );
                      })}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </NavigationMenuItem>
            )}
          </NavigationMenuList>
        </NavigationMenu>
      );
    }

    // Vertical orientation - use visibleMenuItems (deduplicated and filtered)
    // Nav-item CSS vars now live on the widget root, so only layout margins remain here.
    const verticalMenuStyle = {
      marginTop: verticalAlignment === 'center' ? 'auto' : verticalAlignment === 'bottom' ? 'auto' : undefined,
      marginBottom: verticalAlignment === 'center' ? 'auto' : undefined,
    };

    return (
      <div
        className={`navigation-vertical-menu nav-align-${horizontalAlignment} ${
          navItemSize === 'equalWidth' ? 'nav-equal-width' : ''
        }`}
        style={verticalMenuStyle}
      >
        {visibleMenuItems.map((item) => {
          if (item.isGroup) {
            return (
              <RenderNavGroup
                key={item.id}
                group={item}
                selectedItemId={selectedItemId}
                onItemClick={handleItemClick}
                styles={styles}
                displayStyle={displayStyle}
                orientation={orientation}
                darkMode={darkMode}
                childAlignment={childAlignment}
                isExpanded={!!expandedGroups[item.id]}
                onToggleExpand={toggleGroupExpanded}
              />
            );
          }
          return (
            <RenderNavItem
              key={item.id}
              item={item}
              isSelected={item.id === selectedItemId}
              onItemClick={handleItemClick}
              styles={styles}
              displayStyle={displayStyle}
              orientation={orientation}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className={cx('navigation-widget', {
        'dark-theme': darkMode,
        'navigation-disabled': disabledState,
        'navigation-horizontal': orientation === 'horizontal',
        'navigation-vertical': orientation === 'vertical',
      })}
      style={{ ...navItemStyles, ...containerStyle }}
      data-cy={dataCy}
      role="navigation"
      aria-label="Navigation menu"
    >
      {/* Hidden measurement container for calculating item widths */}
      {orientation === 'horizontal' && (
        <div
          ref={measurementContainerRef}
          style={{
            position: 'absolute',
            top: '-9999px',
            left: '-9999px',
            visibility: 'hidden',
            whiteSpace: 'nowrap',
            display: 'flex',
            padding: '0px',
            fontSize: '14px',
          }}
        >
          {visibleMenuItems.map((item) => (
            <div
              key={`measure-${item.id}`}
              data-id={item.id}
              style={{
                padding: `0px ${item.isGroup ? '30px' : '10px'} 0px ${
                  displayStyle === 'textAndIcon' ? '32px' : '10px'
                }`,
                fontWeight: 500,
              }}
            >
              {toDisplayText(item.label)}
            </div>
          ))}
        </div>
      )}
      {renderContent()}
    </div>
  );
};
