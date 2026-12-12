import React from 'react';
import { render } from '@testing-library/react';
import GRPCComponent from '../GRPC';

jest.mock('@/_ui/Select', () => () => <div data-testid="mock-select" />);
jest.mock('@/AppBuilder/CodeEditor', () => () => <div data-testid="mock-code-hinter" />);

describe('GRPCComponent', () => {
  const baseProps = {
    darkMode: false,
    options: {},
    optionsChanged: jest.fn(),
    queryName: 'grpcQuery1',
  };

  it('renders without crashing when protobuf value is undefined', () => {
    const { container } = render(
      <GRPCComponent {...baseProps} selectedDataSource={{ options: {} }} />
    );
    expect(container).toBeTruthy();
  });

  it('renders without crashing when protobuf value is invalid JSON', () => {
    const { container } = render(
      <GRPCComponent
        {...baseProps}
        selectedDataSource={{ options: { protobuf: { value: '{invalid-json' } } }}
      />
    );
    expect(container).toBeTruthy();
  });

  it('renders without crashing when protobuf value is valid JSON', () => {
    const { container } = render(
      <GRPCComponent
        {...baseProps}
        selectedDataSource={{
          options: { protobuf: { value: JSON.stringify({ Greeter: ['SayHello'] }) } },
        }}
      />
    );
    expect(container).toBeTruthy();
  });
});
