import React from 'react';
import { render } from '@testing-library/react';
import { IFrame } from '../IFrame';

describe('IFrame widget', () => {
  const frameSrc = (source) => {
    const { container } = render(
      <IFrame
        width={300}
        height={200}
        properties={{ source, loadingState: false, disabledState: false, visibility: true }}
        styles={{ boxShadow: 'none' }}
        dataCy="iframe"
        setExposedVariable={jest.fn()}
        setExposedVariables={jest.fn()}
      />
    );
    return container.querySelector('iframe').getAttribute('src');
  };

  it.each([
    'https://example.com/page',
    'http://example.com',
    '/applications/embedded',
    'data:text/html,<p>hello</p>',
    'blob:https://example.com/0f8b2c',
    'about:blank',
  ])('frames %s as given', (source) => {
    expect(frameSrc(source)).toBe(source);
  });

  it.each([
    'javascript:alert(document.domain)',
    'JaVaScRiPt:alert(1)',
    '  javascript:alert(1)',
    'java\tscript:alert(1)',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
  ])('shows a blank frame instead of %j', (source) => {
    expect(frameSrc(source)).toBe('about:blank');
  });
});
