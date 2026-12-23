import React from 'react';
import { render, screen } from '@testing-library/react';

import HoverActionCard from '../HoverActionCard';

describe('HoverActionCard', () => {
  it('renders the title, description and icon', () => {
    render(<HoverActionCard icon={<svg data-testid="icon" />} title="Postgres" description="A database" />);

    expect(screen.getByRole('heading', { name: 'Postgres' })).toBeInTheDocument();
    expect(screen.getByText('A database')).toBeInTheDocument();
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  it('omits the description and hover content when not given', () => {
    const { container } = render(<HoverActionCard title="Postgres" />);

    expect(container.querySelector('p')).toBeNull();
    expect(container.querySelector('.tw-absolute')).toBeNull();
  });

  it('renders hover content and hides the icon on hover only when it is present', () => {
    const { rerender } = render(
      <HoverActionCard icon={<svg data-testid="icon" />} title="T" hoverContent={<button>Go</button>} />
    );
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
    expect(screen.getByTestId('icon').parentElement.parentElement).toHaveClass('group-hover:tw-hidden');

    rerender(<HoverActionCard icon={<svg data-testid="icon" />} title="T" />);
    expect(screen.getByTestId('icon').parentElement.parentElement).not.toHaveClass('group-hover:tw-hidden');
  });

  it('merges per-part class overrides over the defaults', () => {
    render(
      <HoverActionCard
        data-cy="card"
        icon={<svg data-testid="icon" />}
        title="T"
        description="D"
        headerEnd={<em>E</em>}
        hoverContent={<span>H</span>}
        classes={{
          root: 'tw-h-auto',
          header: 'header-x',
          icon: 'icon-x',
          headerEnd: 'end-x',
          text: 'text-x',
          title: 'title-x',
          description: 'desc-x',
          hoverContent: 'hover-x',
        }}
      />
    );

    const root = document.querySelector('[data-cy="card"]');
    expect(root).toHaveClass('tw-h-auto');
    expect(root).not.toHaveClass('tw-h-[8.75rem]');
    expect(screen.getByTestId('icon').parentElement.parentElement).toHaveClass('header-x');
    expect(screen.getByTestId('icon').parentElement).toHaveClass('icon-x');
    expect(screen.getByText('E').parentElement).toHaveClass('end-x');
    expect(screen.getByText('T').parentElement).toHaveClass('text-x');
    expect(screen.getByText('T')).toHaveClass('title-x');
    expect(screen.getByText('D')).toHaveClass('desc-x');
    expect(screen.getByText('H').parentElement).toHaveClass('hover-x');
  });

  it('renders headerEnd only when given, and lets its wrapper be restyled', () => {
    const { rerender } = render(<HoverActionCard title="T" />);
    expect(screen.queryByText('Coming soon')).not.toBeInTheDocument();

    rerender(<HoverActionCard title="T" headerEnd={<em>Coming soon</em>} classes={{ headerEnd: 'end-x' }} />);
    expect(screen.getByText('Coming soon').parentElement).toHaveClass('end-x');
  });

  it('hides the whole header row, icon and headerEnd together, on hover when there is hover content', () => {
    const props = { title: 'T', icon: <svg data-testid="icon" />, headerEnd: <em>Soon</em> };
    const { rerender } = render(<HoverActionCard {...props} hoverContent={<button>Go</button>} />);
    const header = screen.getByTestId('icon').parentElement.parentElement;
    expect(header).toHaveClass('tw-flex', 'group-hover:tw-hidden');
    expect(header).toContainElement(screen.getByText('Soon'));

    rerender(<HoverActionCard {...props} />);
    expect(screen.getByTestId('icon').parentElement.parentElement).not.toHaveClass('group-hover:tw-hidden');
  });

  it('renders a div when asked', () => {
    render(<HoverActionCard as="div" data-cy="card" title="T" />);
    expect(document.querySelector('[data-cy="card"]').tagName).toBe('DIV');
  });
});
