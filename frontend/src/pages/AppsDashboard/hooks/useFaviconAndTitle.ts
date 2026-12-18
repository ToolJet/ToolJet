import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { setFaviconAndTitle } from '@white-label/whiteLabelling';

import { useWhiteLabellingStore } from '@/_stores/whiteLabellingStore';

// Same favicon and title the legacy HomePage gets from `withRouter`; re-runs when the white-label details load.
export function useFaviconAndTitle() {
  const location = useLocation();
  const whiteLabelFavicon = useWhiteLabellingStore((state: { whiteLabelFavicon: string }) => state.whiteLabelFavicon);
  const whiteLabelText = useWhiteLabellingStore((state: { whiteLabelText: string }) => state.whiteLabelText);

  useEffect(() => {
    setFaviconAndTitle(location);
  }, [whiteLabelFavicon, whiteLabelText, location]);
}
