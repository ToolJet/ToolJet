// The tables a commit would carry, named above the commit button.
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { authenticationService } from '@/_services';
import { PushTablesLine } from '..';

beforeEach(() => {
  // A signed-in visitor: without one the shared handler leaves 400 and 401 alone.
  jest
    .spyOn(authenticationService, 'currentSessionValue', 'get')
    .mockReturnValue({ authentication_status: true } as never);
});

function serve(respond: () => Response) {
  const asked = jest.fn();
  server.use(
    http.get('*/app-git/app-1/versions/v1/tables', () => {
      asked();
      return respond();
    })
  );
  return asked;
}

it.each([
  [['a'], 'This push includes tables: a'],
  [['a', 'b', 'c', 'd', 'e'], 'This push includes tables: a, b, c, d, e'],
  [['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'This push includes tables: a, b, c, d, e and 2 more'],
])('should name %j', async (tables, text) => {
  serve(() => HttpResponse.json({ tables }));

  render(<PushTablesLine appId="app-1" versionId="v1" />);

  expect(await screen.findByText(text)).toBeInTheDocument();
});

it.each([
  ['no tables', () => HttpResponse.json({ tables: [] })],
  ['an older server', () => HttpResponse.json({ message: 'Not found' }, { status: 404 })],
  ['a failure', () => HttpResponse.json({}, { status: 500 })],
  ['no field', () => HttpResponse.json({})],
])('should show nothing, but keep its space, for %s', async (_, respond) => {
  const asked = serve(respond);

  const { container } = render(<PushTablesLine appId="app-1" versionId="v1" />);
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(container).toHaveTextContent('');
  expect(container.firstChild).toHaveClass('tw-h-8');
});

// The shared response handler answers these with a popup, a redirect or a reload. A preview must do none of that.
it.each([
  [451, 'Upgrade your plan to add more apps'],
  [404, 'App is not available on this branch'],
  [403, 'no-accessible-pages'],
  [400, 'Bad request'],
  [401, 'Unauthorized'],
])('should stay silent on a %s', async (status, message) => {
  const root = document.createElement('div');
  root.id = 'modal-div';
  document.body.appendChild(root);
  // jsdom can't navigate, and says so here whenever the page is sent somewhere else or reloaded.
  const navigated = jest.fn();
  const virtualConsole = (window as any)._virtualConsole;
  virtualConsole.on('jsdomError', navigated);
  const asked = serve(() => HttpResponse.json({ message }, { status }));

  const { container } = render(<PushTablesLine appId="app-1" versionId="v1" />);
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 200));
  virtualConsole.off('jsdomError', navigated);

  expect(navigated).not.toHaveBeenCalled();
  expect(document.body).not.toHaveTextContent(message);
  expect(container).toHaveTextContent('');
  root.remove();
});

it('should ask for nothing without a version', () => {
  const asked = serve(() => HttpResponse.json({ tables: ['a'] }));

  render(<PushTablesLine appId="app-1" versionId={undefined} />);

  expect(asked).not.toHaveBeenCalled();
});
