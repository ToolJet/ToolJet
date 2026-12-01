/**
 * ToolJet Storage is a licensed feature. Its built-in data source row exists in every workspace, so the
 * query pickers hide it unless the license turns storage on (CE and an unlicensed EE never offer it).
 */
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useLicenseStore } from '@/_stores/licenseStore';
import DataSourceSelect from '../../DataSourceSelect';
import DataSourcePicker from '../../DataSourcePicker';

jest.mock('react-router-dom', () => ({ ...jest.requireActual('react-router-dom'), useNavigate: () => jest.fn() }));
// Virtuoso measures its viewport, which jsdom cannot; render every row.
jest.mock('react-virtuoso', () => ({
  Virtuoso: ({ data, itemContent }) => {
    const { Fragment } = require('react');
    return (
      <div>
        {data.map((item, i) => (
          <Fragment key={i}>{itemContent(i, item)}</Fragment>
        ))}
      </div>
    );
  },
}));

const staticRow = (kind) => ({ id: `${kind}-id`, kind, name: `${kind}default`, type: 'static', scope: 'global' });

const seed = ({ storage }) => {
  act(() => {
    useStore.setState((state) => {
      state.globalDataSources = [staticRow('runjs'), staticRow('tooljetdb'), staticRow('tooljetstorage')];
      state.dataSources = [];
    });
    useLicenseStore.setState({ featureAccess: { storage } });
  });
};

describe('ToolJet Storage data source gate', () => {
  // Unmount before the harness resets the store (its hook is at the root, so it runs after this one).
  afterEach(cleanup);

  describe('the data source select', () => {
    it('offers ToolJet Storage when the license has storage', () => {
      seed({ storage: true });
      render(<DataSourceSelect closePopup={jest.fn()} />);
      expect(screen.getByText('ToolJet Storage')).toBeInTheDocument();
    });

    it('hides ToolJet Storage when the license has no storage, keeping the other built-ins', () => {
      seed({ storage: false });
      render(<DataSourceSelect closePopup={jest.fn()} />);
      expect(screen.queryByText('ToolJet Storage')).not.toBeInTheDocument();
      expect(screen.getByText('ToolJet Database')).toBeInTheDocument();
    });
  });

  describe('the data source picker', () => {
    it('offers ToolJet Storage when the license has storage and the workspace has its row', () => {
      seed({ storage: true });
      render(<DataSourcePicker darkMode={false} />);
      expect(screen.getByText('ToolJet Storage')).toBeInTheDocument();
    });

    it('hides ToolJet Storage when the license has no storage', () => {
      seed({ storage: false });
      render(<DataSourcePicker darkMode={false} />);
      expect(screen.queryByText('ToolJet Storage')).not.toBeInTheDocument();
      expect(screen.getByText('ToolJet DB')).toBeInTheDocument();
    });

    it('hides ToolJet Storage when the workspace has no built-in row', () => {
      seed({ storage: true });
      act(() => {
        useStore.setState((state) => {
          state.globalDataSources = [staticRow('runjs')];
        });
      });
      render(<DataSourcePicker darkMode={false} />);
      expect(screen.queryByText('ToolJet Storage')).not.toBeInTheDocument();
    });
  });
});
