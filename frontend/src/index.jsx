// Must stay the first import: a sandboxed viewer page has no storage until this installs stand-ins.
import '@/_helpers/sandboxedDocument';
import { installActionConfirmation } from '@/_helpers/actionConfirmation';
import React from 'react';
import { createRoot } from 'react-dom/client';

import * as Sentry from '@sentry/react';
import { useLocation, useNavigationType, createRoutesFromChildren, matchRoutes } from 'react-router-dom';
import { appService, aiOnboardingService } from '@/_services';
import { initFrontendMetrics } from '@/_services/frontend-metrics.service';
import { persistAiCookiesFromUrl } from '@/_helpers/aiOnboardingCookies';
import { RootRouter } from './RootRouter';
// eslint-disable-next-line import/no-unresolved
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import Backend from 'i18next-http-backend';
import config from 'config';
import { captureMcpOAuthBootstrap } from './McpOAuth/bootstrap';

// OAuth bootstrap fragments are credentials. Remove them before config,
// analytics, error reporting, or the router can capture the page URL.
captureMcpOAuthBootstrap();

// Admin and credential actions the server holds back for a password confirmation: ask, then send them again.
installActionConfirmation();

// When on a custom domain, use relative API path so requests go through the
// Cloudflare Worker proxy, making cookies first-party (fixes incognito sign-in).
// Compare hostnames (not origins) so local dev with different ports is unaffected.
try {
  const apiHostname = new URL(config.apiUrl, window.location.origin).hostname;
  if (apiHostname !== window.location.hostname) {
    const apiPath = new URL(config.apiUrl, window.location.origin).pathname.replace(/\/$/, '');
    config.apiUrl = apiPath || '/api';
  }
} catch {
  // apiUrl is already relative — no override needed
}

const AppWithProfiler = Sentry.withProfiler(RootRouter);

appService
  .getConfig()
  .then((config) => {
    console.log({ config });

    window.public_config = config;

    initFrontendMetrics();

    const language = config.LANGUAGE || 'en';
    const path = config?.SUB_PATH || '/';
    i18n
      .use(Backend)
      .use(initReactI18next)
      .init({
        load: 'languageOnly',
        fallbackLng: 'en',
        lng: language,
        backend: {
          loadPath: `${path}assets/translations/{{lng}}.json`,
        },
      });

    if (window.public_config.APM_VENDOR === 'sentry') {
      const tooljetServerUrl = window.public_config.TOOLJET_SERVER_URL;
      const tracingOrigins = ['localhost', /^\//];
      const releaseVersion = window.public_config.RELEASE_VERSION
        ? `tooljet-${window.public_config.RELEASE_VERSION}`
        : 'tooljet';

      if (tooljetServerUrl) tracingOrigins.push(tooljetServerUrl);

      Sentry.init({
        dsn: window.public_config.SENTRY_DNS,
        debug: !!window.public_config.SENTRY_DEBUG,
        release: releaseVersion,
        name: 'react',
        integrations: [
          new Sentry.BrowserTracing({
            routingInstrumentation: Sentry.reactRouterV6Instrumentation(
              React.useEffect,
              useLocation,
              useNavigationType,
              createRoutesFromChildren,
              matchRoutes
            ),
          }),
        ],
        tracesSampleRate: 0.5,
        tracePropagationTargets: tracingOrigins,
      });
    }
  })
  .then(() => persistAiCookiesFromUrl((cookies) => aiOnboardingService.setAiCookie(cookies)))
  .then(() => {
    createRoot(document.getElementById('app')).render(<AppWithProfiler />);

    // App booted successfully — clear the .catch() below's reload flag so a later boot failure can
    // auto-reload again. The chunk reload guard (chunkReloadGuard.ts) is time-based and isn't cleared
    // here: route chunks load after boot, so clearing it would let a failing chunk reload forever.
    sessionStorage.removeItem('boot_reload');
  })
  .catch((error) => {
    // If getConfig() or initialization fails (network error, auth redirect, stale response),
    // React never mounts and the page stays stuck on the HTML loading spinner forever.
    // Try one automatic reload to recover — the `boot_reload` flag prevents infinite loops.
    console.error('App failed to initialize:', error);
    if (!sessionStorage.getItem('boot_reload')) {
      sessionStorage.setItem('boot_reload', 'true');
      window.location.reload();
    }
    // If boot_reload flag is already set, we've already tried once.
    // Don't reload again — the issue is likely persistent (server down, etc.).
  });
