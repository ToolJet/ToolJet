import React from 'react';
import DynamicForm from '@/_components/DynamicForm';

import { allOperations } from '@tooljet/plugins/client';
import { Restapi } from './Restapi';
// eslint-disable-next-line import/no-unresolved
import { Runjs } from './Runjs';
import { Runpy } from './Runpy';
import { Openapi } from './Openapi';
import { Workflows } from './Workflows';
import Grpc from './GRPC';
import Grpcv2 from './GRPCv2';
import tooljetDbOperations from './TooljetDatabase/operations.json';
import { withEditionSpecificComponent } from '@/modules/common/helpers/withEditionSpecificComponent';

import { querySelectStyle } from '@/_ui/Select/styles';
import { getQueryPluginSchemaForSurface } from '@/AppBuilder/QueryManager/utils';

const selectStylesFor = (surface) => (width) => {
  const darkMode = localStorage.getItem('darkMode') === 'true';
  return querySelectStyle(surface, darkMode, width);
};

// ToolJet Storage is EE only. The real editor lives in the Appbuilder module of the EE submodule; the
// registry swaps it in by this function's name, so CE keeps this inert fallback.
function Tooljetstorage() {
  return <div className="tw-p-4 tw-text-text-placeholder">ToolJet Storage is not available in this edition.</div>;
}

export const allSources = {
  ...Object.keys(allOperations).reduce((accumulator, currentValue) => {
    accumulator[currentValue] = (props) => (
      <div className="query-editor-dynamic-form-container">
        <DynamicForm
          animateSelectMenus={props.surface === 'right'}
          schema={getQueryPluginSchemaForSurface(allOperations[currentValue], props.surface)}
          {...props}
          computeSelectStyles={selectStylesFor(props.surface)}
          layout="horizontal"
        />
      </div>
    );
    return accumulator;
  }, {}),
  Tooljetdb: (props) => (
    <DynamicForm
      animateSelectMenus={props.surface === 'right'}
      schema={tooljetDbOperations}
      {...props}
      layout="horizontal"
    />
  ),
  Tooljetstorage: withEditionSpecificComponent(Tooljetstorage, 'Appbuilder'),
  Restapi,
  Runjs,
  Runpy,
  Openapi,
  Grpc,
  Grpcv2,
  Workflows,
};

export const source = (props) => (
  <div className="query-editor-dynamic-form-container">
    <DynamicForm
      animateSelectMenus={props.surface === 'right'}
      schema={props.pluginSchema}
      {...props}
      computeSelectStyles={selectStylesFor(props.surface)}
      layout="horizontal"
    />
  </div>
);
