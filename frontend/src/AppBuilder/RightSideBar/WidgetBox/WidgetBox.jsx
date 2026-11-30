import React from 'react';
import WidgetIcon from '@/../assets/images/icons/widgets';
import { useTranslation } from 'react-i18next';
import { getWidgetVersionLabel } from './widgetVersionLabel';
import { ComponentTile } from './ComponentTile';

export const WidgetBox = ({ component, darkMode }) => {
  const { t } = useTranslation();
  const versionLabel = getWidgetVersionLabel(component.component);
  return (
    <ComponentTile
      dataCy={`widget-list-box-${component.displayName.toLowerCase().replace(/\s+/g, '-')}`}
      badge={versionLabel && <p className="widget-version-beta-identifier">{versionLabel}</p>}
      icon={
        <WidgetIcon
          name={component.name.toLowerCase()}
          version={component?.version}
          fill={darkMode ? '#3A3F42' : '#D7DBDF'}
        />
      }
      title={t(`widget.${component.name}.displayName`, component.displayName)}
    />
  );
};
