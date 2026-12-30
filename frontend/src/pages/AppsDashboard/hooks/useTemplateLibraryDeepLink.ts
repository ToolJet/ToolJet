import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useAppsStore } from '@/_stores/appsStore';

import type { TAppType } from '../helper';

// Deep link (e.g. from Get Started): `?fromtemplate=true` opens the template library once, then drops the param.
export function useTemplateLibraryDeepLink(appType: TAppType) {
  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);

  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (appType !== 'front-end' || !searchParams.get('fromtemplate')) return;

    setAppDialogState({ type: 'choose-from-template', appDetails: null });

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('fromtemplate');

    setSearchParams(nextParams, { replace: true });
  }, [appType, searchParams, setAppDialogState, setSearchParams]);
}
