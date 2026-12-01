import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clampComponentMenuPosition } from './componentContextMenuUtils';
import './componentContextMenu.scss';

export default function ComponentMenuOverlay({ position, onClose, darkMode, children }) {
  const root = useRef(null);
  const [coordinates, setCoordinates] = useState({ left: position.x, top: position.y });
  useLayoutEffect(() => {
    const update = () => {
      if (!root.current) return;
      const rect = root.current.getBoundingClientRect();
      setCoordinates(
        clampComponentMenuPosition(position, rect, { width: window.innerWidth, height: window.innerHeight })
      );
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (root.current) observer?.observe(root.current);
    return () => observer?.disconnect();
  }, [position]);
  useEffect(() => {
    const outside = (event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) onClose();
    };
    const key = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
      if (event.key === 'Tab') onClose();
    };
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', outside, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return createPortal(
    <div
      ref={root}
      className={`popover show component-context-menu inspector-header-actions-menu ${darkMode ? 'dark-theme' : ''}`}
      style={{
        ...coordinates,
        position: 'fixed',
        zIndex: 1080,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100vh - 16px)',
        overflow: 'auto',
      }}
      data-cy="component-context-menu"
    >
      {children}
    </div>,
    document.body
  );
}
