import React from 'react';
import { render } from '@testing-library/react';

import { Icon } from '@/AppBuilder/CodeBuilder/Elements/Icon';

const byCy = (cy) => document.querySelector(`[data-cy="${cy}"]`);

describe('icon field', () => {
  it('hides the show/hide eye only when the field meta says hideVisibilityToggle', () => {
    // Break this catches: a library icon field showing an eye that writes an iconVisibility style nobody reads,
    // or native icon fields losing their eye — including those whose definitions carry a leftover
    // `visibility: false` (the b1d518fcc3 regression).
    const { unmount } = render(<Icon value="IconBell" onChange={jest.fn()} meta={{ hideVisibilityToggle: true }} />);
    expect(byCy('icon-visibility-button')).toBeNull();
    unmount();

    const second = render(<Icon value="IconBell" onChange={jest.fn()} meta={{ displayName: 'Icon' }} />);
    expect(byCy('icon-visibility-button')).toBeInTheDocument();
    second.unmount();

    render(<Icon value="IconBell" onChange={jest.fn()} meta={{ displayName: 'Icon', visibility: false }} />);
    expect(byCy('icon-visibility-button')).toBeInTheDocument();
  });
});
