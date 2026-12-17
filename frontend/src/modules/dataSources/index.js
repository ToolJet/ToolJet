import React from 'react';
import { Route } from 'react-router-dom';

import DataSourceList from '@/pages/DataSourceList';
import DataSourceDetail from '@/pages/DataSourceDetail';
/* NOTE:
    This file should be the entry point to a module. 
    Anything inside the module shouldn't be accessible outside module folder 
*/
// Rendered inside the shared dashboard shell (AppsDashboardRoute), which owns the guards and Layout.
const getDataSourcesRoutes = (props) => [
  <Route exact key="data-sources" path="/:workspaceId/data-sources" element={<DataSourceList />} />,
  <Route
    exact
    key="data-sources-selected"
    path="/:workspaceId/data-sources/:selectedId"
    element={<DataSourceDetail darkMode={props.darkMode} />}
  />,
];

export default getDataSourcesRoutes;
