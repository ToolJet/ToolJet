import React from 'react';
import { Navigate, useParams } from 'react-router-dom';

// Needs the real `:workspaceId`; a literal `/:workspaceId` Navigate target would not interpolate the param.
export const WorkspaceRedirect = ({ to = '' }) => {
  const { workspaceId } = useParams();
  return <Navigate to={`/${workspaceId}${to ? `/${to}` : ''}`} replace />;
};
