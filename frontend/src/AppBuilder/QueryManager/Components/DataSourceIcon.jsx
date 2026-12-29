import React from 'react';
import { getSvgIcon } from '@/_helpers/appUtils';
import { libraryIconSource } from '@/AppBuilder/_utils/libraryQuery';
import RunjsIcon from '@/AppBuilder/QueryManager/Icons/Icons/runjs.svg';
import RunTooljetDbIcon from '@/AppBuilder/QueryManager/Icons/Icons/tooljetdb.svg';
import TooljetStorageIcon from '@/AppBuilder/QueryManager/Icons/Icons/tooljetstorage.svg';
import RunpyIcon from '@/AppBuilder/QueryManager/Icons/Icons/runpy.svg';
import IfIcon from '@assets/images/icons/if.svg';
import LoopIcon from '@assets/images/icons/loop.svg';
import AgentNodeIcon from '../../../../assets/images/icons/agent-node.svg';
import { Clock3, Library, ListFilter, Reply, UserRoundCheck } from 'lucide-react';

const DataSourceIcon = ({ source: given, height = 25, styles }) => {
  const source = libraryIconSource(given) ?? given;
  const iconFile = source?.plugin?.iconFile?.data ?? source?.plugin?.icon_file?.data;
  const Icon = () => getSvgIcon(source?.kind, height, height, iconFile, styles);

  switch (source?.kind) {
    case 'runjs':
      return <RunjsIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'runpy':
      return <RunpyIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'tooljetdb':
      return <RunTooljetDbIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'tooljetstorage':
      return <TooljetStorageIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'If condition':
      return <IfIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'loop':
      return <LoopIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    case 'filter':
      return (
        <ListFilter size={height} color="var(--primary-accent-strong)" strokeWidth={2} style={{ marginTop: '-3px' }} />
      );
    case 'response':
      return <Reply size={height} color="var(--status-success-strong)" strokeWidth={2} style={{ marginTop: '-3px' }} />;
    case 'agent':
      return <AgentNodeIcon style={{ height: height, width: height, marginTop: '-3px' }} />;
    // The Query library source (pickers, filters): the same mark as "Add to query library", in the brand colour.
    case 'library':
      return <Library size={height} color="var(--icon-brand)" aria-hidden="true" />;
    case 'human':
      return <UserRoundCheck size={height} color="var(--indigo9)" strokeWidth={2} style={{ marginTop: '-3px' }} />;
    case 'wait':
      return (
        <Clock3 size={height} color="var(--status-warning-strong)" strokeWidth={2} style={{ marginTop: '-3px' }} />
      );
    default:
      return <Icon />;
  }
};

export default DataSourceIcon;
