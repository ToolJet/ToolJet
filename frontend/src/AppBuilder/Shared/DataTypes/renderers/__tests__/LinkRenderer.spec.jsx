import React from 'react';
import { render, screen } from '@testing-library/react';
import { LinkRenderer } from '@/AppBuilder/Shared/DataTypes/renderers/LinkRenderer';

// LinkRenderer backs the Table link column and the KeyValuePair link field.
describe('LinkRenderer', () => {
  test.each(['javascript:alert(document.domain)', ' JaVaScRiPt:alert(1)', 'data:text/html,<script>1</script>'])(
    '[LINK-CELL-001] %j renders as text without an href',
    (value) => {
      // Break this catches: an active-content scheme reaching the cell's href.
      render(<LinkRenderer value={value} />);
      const node = screen.getByText(value.trim());
      expect(node.closest('a').hasAttribute('href')).toBe(false);
    }
  );

  test('[LINK-CELL-003] an array cell value holding a script URL renders without an href', () => {
    // Break this catches: a non-string value skipping the scheme check, then being stringified into the href.
    render(<LinkRenderer value={['javascript:alert(1)']} displayText="open" />);
    expect(screen.getByText('open').closest('a').hasAttribute('href')).toBe(false);
  });

  test.each(['https://tooljet.com/docs', '/applications/app', 'mailto:dev@example.com'])(
    '[LINK-CELL-002] %j keeps its href',
    (value) => {
      render(<LinkRenderer value={value} displayText="open" />);
      expect(screen.getByText('open').closest('a')).toHaveAttribute('href', value);
    }
  );
});
