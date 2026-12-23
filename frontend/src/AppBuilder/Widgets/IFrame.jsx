import React, { useEffect, useRef, useState } from 'react';
import Spinner from '@/_ui/Spinner';
import { useBatchedUpdateEffectArray } from '@/_hooks/useBatchedUpdateEffectArray';
import * as strictMode from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/strictMode';
import { themedShadow } from '@/AppBuilder/_helpers/themeStyles';
import { sanitizeUrl } from '@/_helpers/sanitizeUrl';

export const IFrame = function IFrame({
  width,
  height,
  properties,
  styles,
  dataCy,
  setExposedVariable,
  setExposedVariables,
}) {
  // ===== PROPS DESTRUCTURING =====
  const { source, loadingState, disabledState, visibility } = properties;
  const { boxShadow: savedBoxShadow, boxShadowStyle } = styles;
  // The theme shadow (or this widget's own) as CSS.
  const boxShadow = themedShadow(boxShadowStyle, savedBoxShadow);

  // ===== STATE MANAGEMENT =====
  const [exposedVariablesTemporaryState, setExposedVariablesTemporaryState] = useState({
    isLoading: loadingState,
    isVisible: visibility,
    isDisabled: disabledState,
    url: source,
  });
  const iframeRef = useRef(null);

  // ===== HELPER FUNCTIONS =====
  const updateExposedVariablesState = (key, value) => {
    setExposedVariablesTemporaryState((prevState) => ({
      ...prevState,
      [key]: value,
    }));
  };

  // ===== EFFECTS =====
  useBatchedUpdateEffectArray([
    {
      dep: loadingState,
      sideEffect: () => {
        updateExposedVariablesState('isLoading', loadingState);
        setExposedVariable('isLoading', loadingState);
      },
    },
    {
      dep: visibility,
      sideEffect: () => {
        updateExposedVariablesState('isVisible', visibility);
        setExposedVariable('isVisible', visibility);
      },
    },
    {
      dep: disabledState,
      sideEffect: () => {
        updateExposedVariablesState('isDisabled', disabledState);
        setExposedVariable('isDisabled', disabledState);
      },
    },
    {
      dep: source,
      sideEffect: () => {
        updateExposedVariablesState('url', source);
        setExposedVariable('url', source);
      },
    },
  ]);

  useEffect(() => {
    const exposedVariables = {
      url: source,
      isDisabled: disabledState,
      isVisible: visibility,
      isLoading: loadingState,
      setUrl: async function (url) {
        if (typeof url === 'string') {
          updateExposedVariablesState('url', url);
          setExposedVariable('url', url);
        }
      },
      setDisable: async function (value) {
        updateExposedVariablesState('isDisabled', !!value);
        setExposedVariable('isDisabled', !!value);
      },
      setVisibility: async function (value) {
        updateExposedVariablesState('isVisible', !!value);
        setExposedVariable('isVisible', !!value);
      },
      setLoading: async function (value) {
        updateExposedVariablesState('isLoading', !!value);
        setExposedVariable('isLoading', !!value);
      },
      reload: async function () {
        try {
          iframeRef.current?.contentWindow?.location?.reload();
        } catch (e) {
          // Cross-origin iframe — fallback to re-assigning src
          const iframe = iframeRef.current;
          if (iframe) {
            const src = iframe.src;
            iframe.src = '';
            iframe.src = src;
          }
        }
      },
    };

    setExposedVariables(exposedVariables);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ===== MAIN RENDER =====
  return (
    <div
      className="tw-h-full"
      data-disabled={exposedVariablesTemporaryState.isDisabled}
      style={{ display: exposedVariablesTemporaryState.isVisible ? '' : 'none', boxShadow }}
      data-cy={dataCy}
    >
      {exposedVariablesTemporaryState.isLoading ? (
        <div className="tw-flex tw-items-center tw-justify-center tw-h-full">
          <Spinner />
        </div>
      ) : (
        <iframe
          ref={iframeRef}
          key={exposedVariablesTemporaryState.url}
          width={width - 4}
          height={height}
          src={sanitizeUrl(
            strictMode.strictFrameUrl
              ? strictMode.strictFrameUrl(exposedVariablesTemporaryState.url)
              : exposedVariablesTemporaryState.url
          )}
          title="IFrame Widget"
          frameBorder="0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        ></iframe>
      )}
    </div>
  );
};
