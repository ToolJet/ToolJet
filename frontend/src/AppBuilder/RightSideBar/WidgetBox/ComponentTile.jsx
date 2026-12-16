import React from 'react';

// The component picker's tile: an icon box over a name (at most two lines). Components and modules both draw with it.
export const ComponentTile = ({ icon, title, titleClassName, tooltip, badge, dataCy, className }) => {
  return (
    <div className={className} style={{ height: '100%' }}>
      <div className="component-image-wrapper" style={{ height: '56px', width: '72px', position: 'relative' }}>
        <div
          className="component-image-holder d-flex flex-column justify-content-center"
          style={{ height: '100%' }}
          data-cy={dataCy}
        >
          {badge}
          <center>
            <div
              className="widget-svg-container"
              style={{
                width: '24px',
                height: '24px',
                backgroundSize: 'contain',
                backgroundRepeat: 'no-repeat',
              }}
            >
              {icon}
            </div>
          </center>
        </div>
        <div className={`component-title${titleClassName ? ` ${titleClassName}` : ''}`} title={tooltip}>
          {title}
        </div>
      </div>
    </div>
  );
};
