import React, { useEffect, useRef, useState } from 'react';
import { Fade, OverlayTrigger, Popover, Form } from 'react-bootstrap';
import { ListFilter } from 'lucide-react';
import cx from 'classnames';
import { Button } from '@/_ui/LeftSidebar';
import Filter from '@/_ui/Icon/solidIcons/Filter';
import Arrowleft from '@/_ui/Icon/bulkIcons/Arrowleft';
import Tick from '@/_ui/Icon/solidIcons/Tick';
import useShowPopover from '@/_hooks/useShowPopover';
import DataSourceIcon from '../QueryManager/Components/DataSourceIcon';
import { staticDataSources } from '../QueryManager/constants';
import { ToolTip } from '@/_components';
import { PillButton } from '../QueryManager/Components/ParameterDetails';
import useStore from '@/AppBuilder/_stores/store';
import { isQueryLibraryMode } from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { getQueryPopoverMotion } from '@/AppBuilder/panelLayout';

const FilterandSortPopup = ({ darkMode, selectedDataSources, onFilterDatasourcesChange, clearSelectedDataSources }) => {
  const [showMenu, setShowMenu] = useShowPopover(false, '#query-sort-filter-popover', '#query-sort-filter-popover-btn');
  const triggerRef = useRef(null);
  const closeMenu = () => {
    setShowMenu(false);
    triggerRef.current?.focus();
  };
  const [action, setAction] = useState();
  const [search, setSearch] = useState('');
  const sortDataQueries = useStore((state) => state.dataQuery.sortDataQueries);
  const dataSources = useStore((state) => state.dataSources);
  const sortBy = useStore((state) => state.dataQuery.sortBy);
  const sortOrder = useStore((state) => state.dataQuery.sortOrder);
  const dataQueries = useStore((state) => state.dataQuery.queries.modules.canvas);
  const globalDataSources = useStore((state) => state.globalDataSources);
  const sampleDataSources = useStore((state) => state.sampleDataSources);
  const inLibrary = useStore(isQueryLibraryMode);
  const [sources, setSources] = useState();
  const popoverMotion = getQueryPopoverMotion('filter');

  useEffect(() => {
    if (showMenu) {
      const seen = new Set();
      const createdSources = dataQueries.map((query) => {
        const globalDS = [...dataSources, ...globalDataSources, ...(sampleDataSources ? [sampleDataSources] : [])].find(
          (source) => source.id === query.data_source_id
        );
        if (globalDS) {
          return globalDS;
        }
        return {
          ...staticDataSources.find((source) => source.kind === query.kind),
          id: null,
        };
      });
      setSearch('');
      setSources(
        createdSources
          .filter((source) => {
            if (!source.kind && !source.id) return false;
            const key = source.kind + '-' + source.id;
            if (seen.has(key)) {
              return false;
            }
            seen.add(key);
            return true;
          })
          .sort((a, b) => {
            const aChecked = selectedDataSources.some((item) => item.id === a.id && item.kind === a.kind);
            const bChecked = selectedDataSources.some((item) => item.id === b.id && item.kind === b.kind);
            if (aChecked && !bChecked) {
              return -1;
            }
            if (!aChecked && bChecked) {
              return 1;
            }
            return 0;
          })
      );
    } else {
      setAction();
    }
  }, [dataQueries, dataSources, globalDataSources, showMenu, sampleDataSources]);

  const handlePageCallback = (action) => {
    setAction(action);
  };

  const handleSort = (sortBy, sortOrder) => {
    sortDataQueries(sortBy, sortOrder);
    closeMenu();
  };

  const renderPopupComponent = (action) => {
    switch (action) {
      case 'filter-by-datasource':
        return (
          <DataSourceSelector
            search={search}
            setSearch={setSearch}
            sources={sources}
            onFilterDatasourcesChange={onFilterDatasourcesChange}
            onBackBtnClick={() => setAction()}
            selectedDataSources={selectedDataSources}
          />
        );

      default:
        return (
          <div className="card-body p-0 tj-scrollbar query-editor-sort-filter-popup query-editor-sort-filter-body">
            {/* Query library rows carry no kind or data source until a version loads, so there is nothing to filter. */}
            {!inLibrary && (
              <>
                <div className="tw-text-text-placeholder px-3 pb-2 w-100">
                  <span className="tj-text-xsm" data-cy="label-filter-by">
                    Filter by
                  </span>
                </div>
                <div className={`tj-list-btn mx-1 ${selectedDataSources.length ? 'd-flex align-items-center' : ''}`}>
                  <MenuButton
                    id="filter-by-datasource"
                    text="Data source"
                    callback={handlePageCallback}
                    disabled={dataQueries.length === 0}
                    autoFocus={dataQueries.length > 0}
                    noMargin
                  />
                  {selectedDataSources.length ? (
                    <PillButton
                      name={selectedDataSources.length}
                      onRemove={clearSelectedDataSources}
                      onClick={() => handlePageCallback('filter-by-datasource')}
                      className="m-1 bg-slate6"
                      size="sm"
                    />
                  ) : (
                    ''
                  )}
                </div>
                <div className="border-bottom mt-1"></div>
              </>
            )}
            <div className="tw-text-text-placeholder px-3 pb-2 pt-1 w-100">
              <span className="tj-text-xsm" data-cy="label-sort-by">
                Sort by
              </span>
            </div>
            <MenuButton
              id="custom"
              text="Custom order"
              callback={handleSort}
              active={sortBy === 'custom'}
              autoFocus={dataQueries.length === 0 || inLibrary}
            />
            <MenuButton
              id="name"
              order="asc"
              text="Name: A-Z"
              callback={handleSort}
              active={sortBy === 'name' && sortOrder === 'asc'}
            />
            <MenuButton
              id="name"
              order="desc"
              text="Name: Z-A"
              callback={handleSort}
              active={sortBy === 'name' && sortOrder === 'desc'}
            />
            <MenuButton
              id="kind"
              order="asc"
              text="Type: A-Z"
              callback={handleSort}
              active={sortBy === 'kind' && sortOrder === 'asc'}
            />
            <MenuButton
              id="kind"
              order="desc"
              text="Type: Z-A"
              callback={handleSort}
              active={sortBy === 'kind' && sortOrder === 'desc'}
            />
            <MenuButton
              id="updated_at"
              order="asc"
              text="Last modified: oldest first"
              callback={handleSort}
              active={sortBy === 'updated_at' && sortOrder === 'asc'}
            />
            <MenuButton
              id="updated_at"
              order="desc"
              text="Last modified: newest first"
              callback={handleSort}
              active={sortBy === 'updated_at' && sortOrder === 'desc'}
            />
          </div>
        );
    }
  };

  return (
    <OverlayTrigger
      placement="right-end"
      // rootClose={true}
      show={showMenu}
      transition={popoverMotion.transition ? Fade : false}
      overlay={
        <Popover
          key={'page.i'}
          id="query-sort-filter-popover"
          role="group"
          aria-label="Sort and filter queries"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            closeMenu();
          }}
          className={`query-manager-sort-filter-popup ${popoverMotion.className} ${
            darkMode && 'popover-dark-themed dark-theme tj-dark-mode'
          }`}
        >
          <Popover.Body key={'1'} bsPrefix="popover-body" className="px-0 py-1">
            {renderPopupComponent(action)}
          </Popover.Body>
        </Popover>
      }
    >
      <span>
        <ToolTip message="Show sort/filter" placement="bottom">
          <button
            type="button"
            ref={triggerRef}
            id="query-sort-filter-popover-btn"
            aria-label="Show sort/filter"
            aria-expanded={showMenu}
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu((showMenu) => !showMenu);
            }}
            className={cx('position-relative  btn-query-panel-header', {
              active: showMenu,
            })}
            data-cy={`query-filter-button`}
          >
            <ListFilter color="var(--icons-strong)" size={14} />
            {selectedDataSources.length > 0 && <div className="notification-dot"></div>}
          </button>
        </ToolTip>
      </span>
    </OverlayTrigger>
  );
};

const DataSourceSelector = ({
  sources: _sources,
  search,
  setSearch,
  onFilterDatasourcesChange,
  onBackBtnClick,
  selectedDataSources,
}) => {
  const searchBoxRef = useRef(null);
  const [sources, setSources] = useState([]);

  useEffect(() => {
    searchBoxRef.current.focus();
  }, []);

  useEffect(() => {
    setSources(
      _sources.filter((source) => {
        if (!search || !source?.name) {
          return true;
        }
        return source?.name?.toLowerCase().includes(search?.toLowerCase());
      })
    );
  }, [_sources, search]);

  return (
    <div className="card-body p-0 mt-1">
      <div className="border-bottom d-flex px-2">
        <div className="d-flex align-items-center mb-1">
          <button
            type="button"
            aria-label="Back to sort and filter"
            className="border-0 bg-transparent rounded-0 p-0"
            onClick={onBackBtnClick}
          >
            <Arrowleft fill="#3E63DD" tailOpacity={1} />
          </button>
        </div>
        <div>
          <input
            className="bg-transparent border-0 form-control form-control-sm"
            placeholder="Select data source"
            onChange={(e) => setSearch(e.target.value)}
            ref={searchBoxRef}
            value={search}
            data-cy="input-query-ds-filter"
          />
        </div>
      </div>
      <div className="tj-scrollbar py-2 query-ds-filter-list">
        {sources.map((source) => (
          <label
            className={cx('px-2 py-2 tj-list-btn d-block mx-1')}
            key={source.id || source.kind}
            role="button"
            for={`default-${source.id || source.kind}`}
          >
            <Form.Check // prettier-ignore
              type={'checkbox'}
              id={`default-${source.id || source.kind}`}
              onChange={(e) => onFilterDatasourcesChange(source, e.target.value)}
              className="m-0"
              checked={selectedDataSources.some((item) => item.id === source.id && item.kind === source.kind)}
              label={
                <div className="d-flex align-items-center">
                  <DataSourceIcon source={source} height={12} styles={{ minWidth: 12 }} />
                  &nbsp;
                  <span className="ms-1 text-truncate" data-cy={`ds-filter-${source?.name?.toLowerCase()}`}>
                    {source.name}
                  </span>
                </div>
              }
            />
          </label>
        ))}
      </div>
    </div>
  );
};

const MenuButton = ({
  id,
  order,
  text,
  iconSrc,
  disabled = false,
  callback = () => null,
  active,
  noMargin = false,
  autoFocus = false,
}) => {
  const handleOnClick = (e) => {
    e.stopPropagation();
    callback(id, order);
  };

  return (
    <div className={`field ${noMargin ? '' : 'mx-1'} tj-list-btn tw-min-w-0 tw-flex-1`}>
      <button
        type="button"
        onClick={handleOnClick}
        disabled={disabled}
        autoFocus={autoFocus}
        className="unstyled-button d-flex justify-content-between p-2 w-100"
      >
        <Button.Content title={text} iconSrc={iconSrc} direction="left" />
        {active && <Tick width="20" height="20" viewBox="0 0 22 22" fill="var(--indigo9)" />}
      </button>
    </div>
  );
};

export default FilterandSortPopup;
