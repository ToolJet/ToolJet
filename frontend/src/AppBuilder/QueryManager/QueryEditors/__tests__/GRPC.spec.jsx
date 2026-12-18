import React from 'react';
import { render } from '@testing-library/react';
import GRPCComponent from '../GRPC';

jest.mock('@/_ui/Select', () => () => <div data-testid="mock-select" />);
jest.mock('@/AppBuilder/CodeEditor', () => () => <div data-testid="mock-code-hinter" />);

describe('GRPCComponent metaDataOptions parsing', () => {
  const baseProps = {
    darkMode: false,
    selectedDataSource: {
      options: { protobuf: { value: JSON.stringify({ Greeter: ['SayHello'] }) } },
    },
    optionsChanged: jest.fn(),
    queryName: 'grpcQuery1',
  };

  it('renders without crashing when metaDataOptions is invalid JSON', () => {
    const { container } = render(
      <GRPCComponent {...baseProps} options={{ metaDataOptions: '{invalid-json' }} />
    );
    expect(container).toBeTruthy();
  });

  it('renders without crashing when metaDataOptions is already an array', () => {
    const { container } = render(
      <GRPCComponent {...baseProps} options={{ metaDataOptions: [['key', 'val']] }} />
    );
    expect(container).toBeTruthy();
  });

  it('renders without crashing when metaDataOptions is a valid JSON string', () => {
    const { container } = render(
      <GRPCComponent
        {...baseProps}
        options={{ metaDataOptions: JSON.stringify([['key', 'val']]) }}
      />
    );
    expect(container).toBeTruthy();
  });
});
