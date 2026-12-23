const devServerPlugin = require('./src/plugins/devServer/index.js');
import versionsArchived from './versionsArchived.json';

const baseArchivedURL = "https://archived-docs.tooljet.com/docs/";

const lastFiveArchivedVersions = versionsArchived
  .slice(0, 5)
  .map((version, index) => ({
    version,
    url: index === 0 ? baseArchivedURL : `${baseArchivedURL}${version}`
  }));

const isProd = process.env.NODE_ENV === 'production';

/** @type {import('@docusaurus/types').DocusaurusConfig} */
module.exports = {
  title: 'ToolJet',
  tagline: 'Low-code framework to Build internal tools and business apps.',
  url: 'https://docs.tooljet.com',
  baseUrl: '/',
  onBrokenLinks: 'warn',
  onBrokenAnchors: 'warn',
  onBrokenMarkdownLinks: 'warn',
  favicon: 'img/tooljet-ai-favicon.svg',
  organizationName: 'ToolJet', // Usually your GitHub org/user name.
  projectName: 'ToolJet', // Usually your repo name.
  markdown: {
    mermaid: true,
  },
  themes: ['@docusaurus/theme-mermaid'],
  trailingSlash: true,
  // Discover font CSS from HTML instead of waiting for the site's CSS @import.
  stylesheets: [
    'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans&display=swap',
  ],
  headTags: [
    { tagName: 'link', attributes: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
    { tagName: 'link', attributes: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' } },
  ],
  themeConfig: {
    mermaid: {
      theme: { light: 'neutral', dark: 'dark' },
      options: { securityLevel: 'loose' },
    },
    image: 'img/tooljet-mcp-og-image.png',
    // announcementBar: {
    //   id: 'support_us',
    //   content:
    //     'Star our repository on <a target="_blank" rel="noopener noreferrer" href="https://github.com/ToolJet/ToolJet">GitHub</a> to stay updated with new features and contribute to our platform!',
    //   backgroundColor: '#ECF0FE',
    //   textColor: '#4368E3',
    //   isCloseable: true,
    // },
    docs: {
      sidebar: {
        hideable: true,
        autoCollapseCategories: true
      }
    },
    colorMode: {

    },
    navbar: {
      logo: {
        href: '/docs/',
        alt: 'ToolJet Logo',
        src: 'img/docs_logo.svg',
        srcDark: `img/docs_logo_dark.svg`,
        width: 120
      },
      items: [
        {
          type: 'docsVersionDropdown',
          position: 'left',
        },
        {
          type: 'search',
          position: 'right',
        },
        {
          to: '/api',
          label: 'API Reference',
          position: 'right',
          activeBaseRegex: '^/api',
          className: 'navbar-api',
        },
        {
          href: 'https://www.tooljet.com/',
          position: 'right',
          label: 'Website',
          className: 'navbar-signin',
          'aria-label': 'Visit ToolJet Website',
        },
        {
          href: 'https://www.tooljet.com/create-account',
          position: 'right',
          label: 'Try for free',
          className: 'navbar-website',
          'aria-label': 'Try ToolJet for free',
        },
      ],
    },
    footer: {
      style: 'light',
      logo: {
        alt: 'ToolJet Logo',
        src: '/img/docs_logo.svg',
        srcDark: '/img/docs_logo_dark.svg',
      },
      links: [
        {
          title: 'Platform',
          items: [
            { label: 'App builder', href: 'https://www.tooljet.com/ai-app-builder' },
            { label: 'React builder', href: 'https://www.tooljet.com/react-builder' },
            { label: 'AI agent builder', href: 'https://www.tooljet.com/ai-agent-builder' },
            { label: 'Workflows', href: 'https://www.tooljet.com/workflows' },
            { label: 'ToolJet Database', href: 'https://www.tooljet.com/database' },
          ],
        },
        {
          title: 'Solutions',
          items: [
            { label: 'Back office tools', href: 'https://www.tooljet.com/building-back-office-apps' },
            { label: 'Business applications', href: 'https://www.tooljet.com/business-applications' },
            { label: 'Customer portals', href: 'https://www.tooljet.com/customer-portals' },
            { label: 'Self-hosted', href: 'https://www.tooljet.com/self-hosted' },
          ],
        },
        {
          title: 'Templates',
          items: [
            { label: 'Inventory management', href: 'https://www.tooljet.com/templates/inventory-management' },
            { label: 'Recruitment pipeline', href: 'https://www.tooljet.com/templates/recruitment-pipeline' },
            { label: 'Employee onboarding', href: 'https://www.tooljet.com/templates/employee-onboarding' },
            { label: 'Customer support', href: 'https://www.tooljet.com/templates/customer-support' },
            { label: 'All templates', href: 'https://www.tooljet.com/templates' },
          ],
        },
        {
          title: 'Developers',
          items: [
            { label: 'GitHub', href: 'https://github.com/ToolJet/ToolJet' },
            { label: 'Slack community', href: 'https://tooljet.com/slack' },
            { label: 'Blog', href: 'https://blog.tooljet.com/' },
            { label: 'Events', href: 'https://www.tooljet.com/events' },
            { label: 'Academy', href: 'https://www.tooljet.com/academy' },
          ],
        },
        {
          title: 'Company',
          items: [
            { label: 'About', href: 'https://www.tooljet.com/about' },
            { label: 'Trust Center', href: 'https://trust.tooljet.com/' },
            { label: 'Talk to sales', href: 'https://www.tooljet.com/schedule-demo' },
            { label: 'support@tooljet.com', href: 'mailto:support@tooljet.com' },
            { label: 'hello@tooljet.com', href: 'mailto:hello@tooljet.com' },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} ToolJet Solutions, Inc. All rights reserved.
      <img alt="" width="1" height="1" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://static.scarf.sh/a.png?x-pxid=4f00afac-ae1f-4cf6-8c53-8a2c7b3ca206" />
      <script>window.faitracker=window.faitracker||function(){this.q=[];var t=new CustomEvent("FAITRACKER_QUEUED_EVENT");return this.init=function(t,e,a){this.TOKEN=t,this.INIT_PARAMS=e,this.INIT_CALLBACK=a,window.dispatchEvent(new CustomEvent("FAITRACKER_INIT_EVENT"))},this.call=function(){var e={k:"",a:[]};if(arguments&&arguments.length>=1){for(var a=1;a<arguments.length;a++)e.a.push(arguments[a]);e.k=arguments[0]}this.q.push(e),window.dispatchEvent(t)},this.message=function(){window.addEventListener("message",function(t){"faitracker"===t.data.origin&&this.call("message",t.data.type,t.data.message)})},this.message(),this.init("okh5zgrqwwcsl4ac5rqac309eup0mjb3",{host:"https://api.factors.ai"}),this}(),function(){var t=document.createElement("script");t.type="text/javascript",t.src="https://app.factors.ai/assets/factors.js",t.async=!0,(d=document.getElementsByTagName("script")[0]).parentNode.insertBefore(t,d)}();</script>      
      <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start': new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0], j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src= 'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-5L8R522S');</script>
      <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-5L8R522S" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
      <script>
      (function () {
          const hubspotKeys = ['__hstc', '__hssc', '__hsfp'];
          const marketingKeys = ['utm_', '_hs', '_gl', 'li'];
          const exactKeys = ['gclid', '_ga', '_gid', 'msclkid', 'fbclid', 'li_fat_id', 'gbraid'];
          function getStoredParams() {
              const keys = JSON.parse(localStorage.getItem("storedQueryParamsKeys") || "[]");
              const params = {};
              keys.forEach(key => {
                  const val = localStorage.getItem(key);
                  if (val) params[key] = val;
              });
              return params;
          }
          function storeUTMParams() {
              try {
                  const url = new URL(window.location.href);
                  const params = new URLSearchParams(url.search);
                  const storedParams = {};
                  const keysToStore = [];
                  for (const [key, value] of params.entries()) {
                      const isMatch = exactKeys.includes(key) || marketingKeys.some(prefix => key.startsWith(prefix)) || hubspotKeys.includes(key);
                      if (isMatch && value && value !== '[object Object]') {
                        localStorage.setItem(key, value);
                          storedParams[key] = value;
                          keysToStore.push(key);
                      }
                  }
                  if (keysToStore.length > 0) {
                      localStorage.setItem("storedQueryParamsKeys", JSON.stringify(keysToStore));
                  }
              } catch (e) {
                  console.warn('UTM store error:', e);
              }
          }
          function appendTrackingToLinks() {
              const utmParams = getStoredParams();
              const links = document.querySelectorAll('a[href]');
              const allowedDomains = ['tooljet.ai', 'tooljet.com', 'tooljet.webflow.io', 'docs.tooljet.ai'];
              links.forEach(link => {
                  const href = link.getAttribute('href');
                  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
                  const tempA = document.createElement('a');
                  tempA.href = href;
                  const isInternal = allowedDomains.some(domain => tempA.hostname === domain || tempA.hostname.endsWith('.' + domain));
                  if (!isInternal || tempA.origin === window.location.origin) return;
                  const linkParams = new URLSearchParams(tempA.search);
                  Object.entries(utmParams).forEach(([key, value]) => {
                      if (!linkParams.has(key)) linkParams.set(key, value);
                  });
                  const newHref = tempA.origin + tempA.pathname + (linkParams.toString() ? '?' + linkParams.toString() : '') + tempA.hash;
                  link.setAttribute('href', newHref);
              });
          }
          // NEW: Function to build URL with stored UTM parameters
          function buildUrlWithStoredParams(baseUrl) {
              try {
                  const storedParams = getStoredParams();
                  if (Object.keys(storedParams).length === 0) {
                      return baseUrl;
                  }
                  const url = new URL(baseUrl, window.location.origin);
                  const urlParams = new URLSearchParams(url.search);
                  // Add stored parameters that don't already exist in the URL
                  Object.entries(storedParams).forEach(([key, value]) => {
                      if (!urlParams.has(key)) {
                          urlParams.set(key, value);
                      }
                  });
                  const finalUrl = url.origin + url.pathname +
                      (urlParams.toString() ? '?' + urlParams.toString() : '') +
                      url.hash;
                  return finalUrl;
              } catch (e) {
                  console.warn('Error building URL with params:', e);
                  return baseUrl;
              }
          }
          function clearStoredUTMParams() {
              try {
                  const storedKeys = JSON.parse(localStorage.getItem("storedQueryParamsKeys") || "[]");
                  storedKeys.forEach(key => {
                      localStorage.removeItem(key);
                  });
                  localStorage.removeItem("storedQueryParamsKeys");
              } catch (e) {
                  console.warn('Error clearing UTM params:', e);
              }
          }
          // Run when the page loads
          window.addEventListener('load', () => {
              clearStoredUTMParams();
              storeUTMParams();
              appendTrackingToLinks();
          });
          // Run before the user leaves the page
          window.addEventListener('beforeunload', () => {
              clearStoredUTMParams();
          });
          // Expose functions for manual use
          window.clearStoredUTMParams = clearStoredUTMParams;
          window.getStoredUTMParams = getStoredParams; // NEW: Access stored params
          window.buildUrlWithStoredParams = buildUrlWithStoredParams; // NEW: Build URLs with UTM params
      })();
      </script>
      <script>
      document.addEventListener('DOMContentLoaded', function () {
          console.log("Script for cookie called");
          var cookieName = "source_page";
          var domain = ".tooljet.ai";
          var maxAge = 7 * 24 * 60 * 60; // 7 days
          var currentHost = window.location.hostname;
          var fullUrl = window.location.href;
          // Helper: read cookie
          function getCookie(name) {
              var match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
              return match ? decodeURIComponent(match[2]) : null;
          }
          // Helper: set cookie
          function setCookie(name, value, maxAgeSeconds, domain) {
              document.cookie =
                  name + "=" + encodeURIComponent(value) +
                  "; path=/; domain=" + domain +
                  "; max-age=" + maxAgeSeconds + ";";
          }
          // If user is on blog.tooljet.ai → always update cookie with latest blog URL
          // Else → do not overwrite, just keep existing one
          if (currentHost.includes("blog.tooljet.ai")) {
              setCookie(cookieName, fullUrl, maxAge, domain);
              console.log("Updated source_page cookie with latest blog URL: " + fullUrl);
          } else {
              console.log("Not on blog domain — keeping existing source_page: " + getCookie(cookieName));
          }
      });
      </script>
      <!-- Start of HubSpot Embed Code -->
      <script type="text/javascript" id="hs-script-loader" async defer src="//js.hs-scripts.com/39494431.js"></script>
      <!-- End of HubSpot Embed Code -->
      `,
    },
    algolia: {
      appId: 'O8HQRLI0WA',
      apiKey: process.env.ALGOLIA_API_KEY || 'development', // Public API key: it is safe to commit it
      indexName: 'tooljet',
      contextualSearch: true,
      insights: true,
      externalUrlRegex: 'external\\.com|domain\\.com',
    },
  },
  presets: [
    [
      '@docusaurus/preset-classic',
      {
        docs: {
          sidebarPath: require.resolve('./sidebars.js'),
          // Please change this to your repo.
          editUrl: 'https://github.com/ToolJet/Tooljet/blob/develop/docs/',
          includeCurrentVersion: true, 
          lastVersion: '4.0.0-LTS',
          // Render PR deploys set build_lts: 'true' (preview label) builds LTS only,
          // 'false' (prod label) builds beta + LTS. Unset (Netlify, local) builds every version.
          onlyIncludeVersions:
            process.env.build_lts === 'true' ? ['4.0.0-LTS']
            : process.env.build_lts === 'false' ? ['current', '4.0.0-LTS', '3.16.0-LTS']
            : undefined,
          versions: {
            current: {
              label: 'beta 🚧',
              path: 'beta',
              banner: 'none',
              badge: false,
              // Same content as the latest LTS until next-version work lands; keep /docs/ the only indexed copy.
              noIndex: true,
            },
            "2.50.0-LTS": {
              // Keep legacy docs readable, but prefer current docs in search.
              noIndex: true,
              label: '2.50.0-LTS (Legacy)',
              banner: 'none',
              badge: false
            },
            "3.0.0-LTS": {
              // Keep legacy docs readable, but prefer current docs in search.
              noIndex: true,
              banner: 'none',
              badge: false
            },
            "3.5.0-LTS": {
              // Keep legacy docs readable, but prefer current docs in search.
              noIndex: true,
              banner: 'none',
              badge: false
            },
            "3.16.0-LTS": {
              label: '3.16 - 3.20 LTS',
              banner: 'none',
              badge: false
            },
            "4.0.0-LTS": {
              banner: 'none',
              badge: false
            }
          }
        },
        theme: {
          customCss: [
            require.resolve('./src/css/custom.css'),
            require.resolve('./src/css/design-system.css'),
          ],
        },
        sitemap: {
          changefreq: 'weekly',
          priority: 0.5,
          ignorePatterns: [
            '/docs/1.x.x/**',
            '/docs/2.50.0-LTS/**',
            '/docs/3.0.0-LTS/**',
            '/docs/3.5.0-LTS/**',
            '/search',
          ],
          filename: 'sitemap.xml',
        },

        googleTagManager: isProd
          ? {
            containerId: process.env.GTM || 'development',
          }
          : undefined,
      },
    ],
  ],
  plugins: [
    devServerPlugin,
    'plugin-image-zoom',
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'api',
        path: 'api-docs',
        routeBasePath: 'api',
        sidebarPath: require.resolve('./sidebars-api.js'),
      },
    ],
    [
      '@docusaurus/plugin-client-redirects',
      {
        redirects: [
          {
            from: '/',
            to: '/docs/',
          },
          {
            from: '/docs/slack',
            to: 'https://tooljet.com/slack',
          },
          {
            from: '/docs/security/',
            to: '/docs/security/compliance/',
          },
          {
            from: '/docs/setup/cloud-v3-migration',
            to: '/docs/setup/upgrade-to-v3/',
          },
          {
            from: '/docs/build-with-ai/bring-your-own-key',
            to: '/docs/setup/tooljet-ai/bring-your-own-key',
          },
          {
            from: '/docs/build-with-ai/tj-ai-enterprise',
            to: '/docs/setup/tooljet-ai/tj-ai-enterprise',
          },
          {
            from: '/docs/build-with-ai/prompting101',
            to: '/docs/build-with-ai/generate-applications',
          },
          {
            from: '/docs/build-with-ai/ai-best-practices',
            to: '/docs/build-with-ai/generate-applications',
          },
          {
            from: '/docs/build-with-ai/integrating-data',
            to: '/docs/build-with-ai/generate-applications',
          },
          {
            from: '/docs/build-with-ai/debug-components',
            to: '/docs/build-with-ai/overview',
          },
          {
            from: '/docs/tj-setup/observability-otel',
            to: '/docs/tj-setup/observability/observability-otel/',
          },
          {
            from: '/docs/how-to/build-dynamic-forms/',
            to: '/docs/widgets/form/',
          },
          {
            from: '/docs/how-to/use-form-component/',
            to: '/docs/widgets/form/use-form-component/',
          },
          {
            from: '/docs/how-to/use-events-on-chart',
            to: '/docs/widgets/chart/',
          },
          {
            from: '/docs/how-to/bulk-update-multiple-rows',
            to: '/docs/widgets/table/bulk-row-operations/',
          },
          {
            from: '/docs/how-to/delete-multiple-rows',
            to: '/docs/widgets/table/bulk-row-operations/',
          },
          {
            from: '/docs/how-to/loading-image-pdf-from-db',
            to: '/docs/widgets/pdf/loading-image-pdf-from-db/',
          },
          {
            from: '/docs/how-to/pass-query-params-in-custom-components',
            to: '/docs/widgets/custom-component/pass-query-params-in-custom-components/',
          },
          {
            from: '/docs/how-to/access-cellvalue-rowdata',
            to: '/docs/widgets/table/conditional-formatting/',
          },
          {
            from: '/docs/how-to/conditionally-format-table',
            to: '/docs/widgets/table/conditional-formatting/',
          },
          {
            from: '/docs/how-to/display-listview-record-on-new-page',
            to: '/docs/widgets/listview/display-listview-record-on-new-page/',
          },
          {
            from: '/docs/how-to/setup-rsyslog',
            to: '/docs/security/audit-logs/setup-rsyslog/',
          },
          {
            from: '/docs/how-to/access-currentuser',
            to: '/docs/app-builder/custom-code/access-currentuser/',
          },
          {
            from: '/docs/how-to/run-actions-from-runjs',
            to: '/docs/actions/run-actions-from-runjs/',
          },
          {
            from: '/docs/how-to/print-multi-tabs-report',
            to: '/docs/widgets/tabs/print-multi-tabs-report/',
          },
          {
            from: '/docs/how-to/access-users-location',
            to: '/docs/data-sources/runjs/access-users-location/',
          },
          {
            from: '/docs/how-to/use-axios-in-runjs',
            to: '/docs/data-sources/runjs/use-axios-in-runjs/',
          },
          {
            from: '/docs/how-to/intentionally-fail-js-query',
            to: '/docs/data-sources/runjs/intentionally-fail-js-query/',
          },
          {
            from: '/docs/how-to/pass-values-in-rest-api',
            to: '/docs/data-sources/restapi/pass-values-in-rest-api/',
          },
          {
            from: '/docs/how-to/use-to-py-function-in-runpy',
            to: '/docs/data-sources/runpy/use-to-py-function-in-runpy/',
          },
          {
            from: '/docs/how-to/use-s3-signed-url-to-upload-docs',
            to: '/docs/data-sources/s3/use-s3-signed-url-to-upload-docs/',
          },
          {
            from: '/docs/how-to/s3-custom-endpoints',
            to: '/docs/data-sources/s3/s3-custom-endpoints/',
          },
          {
            from: '/docs/how-to/upload-files-aws',
            to: '/docs/data-sources/s3/upload-files-aws/',
          },
          {
            from: '/docs/how-to/upload-files-gcs',
            to: '/docs/data-sources/gcs/upload-files-gcs/',
          },
          {
            from: '/docs/app-builder/left-sidebar/pages',
            to: '/docs/app-builder/building-ui/pages/',
          },
          {
            from: '/docs/how-to/use-url-params-on-load',
            to: '/docs/app-builder/building-ui/pages/',
          },
          {
            from: '/docs/how-to/conditionally-display-components',
            to: '/docs/app-builder/dynamic-access-rule/component-level/',
          },
          {
            from: '/docs/how-to/use-inspector',
            to: '/docs/app-builder/debugging/inspector/',
          },
          {
            from: '/docs/how-to/use-server-side-pagination',
            to: '/docs/widgets/table/serverside-operations/pagination/',
          },
          {
            from: '/docs/how-to/run-query-at-specified-intervals',
            to: '/docs/app-builder/connecting-with-data-sources/query-settings/#run-this-query-periodically',
          },
          {
            from: '/docs/app-builder/connecting-with-data-sources/run-query-at-specified-intervals',
            to: '/docs/app-builder/connecting-with-data-sources/query-settings/#run-this-query-periodically',
          },
          {
            from: '/docs/how-to/use-custom-parameters',
            to: '/docs/app-builder/connecting-with-data-sources/use-custom-parameters/',
          },
          {
            from: '/docs/development-lifecycle/branching-and-pr',
            to: '/docs/development-lifecycle/gitsync/multi-branch/overview',
          },
          {
            from: '/docs/development-lifecycle/gitsync/connect-to-git-repo/gitsync-env-vars/',
            to: '/docs/setup/env-vars#configure-gitsync-via-environment-variables',
          },
          {
            from: '/docs/tooljet-api/',
            to: '/api/',
          },
          {
            from: '/docs/development-lifecycle/cicd/gitsync-api/',
            to: '/api/gitsync-api/',
          },
          {
            from: '/docs/user-management/sso/scim/overview/',
            to: '/api/scim/',
          },
          {
            from: "/docs/build-with-ai/tooljet-mcp/",
            to: "/docs/build-with-ai/mcp/overview/",
          },
          // Pages that exist in 3.16.0-LTS but were removed in 4.0.0-LTS
          {
            from: '/docs/development-lifecycle/gitsync/push/',
            to: '/docs/development-lifecycle/gitsync/single-branch/push-and-pull/#push-a-commit',
          },
          {
            from: '/docs/development-lifecycle/gitsync/pull/',
            to: '/docs/development-lifecycle/gitsync/single-branch/push-and-pull/#pull-a-commit',
          },
          {
            from: '/docs/development-lifecycle/gitsync/connect-to-git-repo/connection-method/',
            to: '/docs/development-lifecycle/gitsync/connect-to-git-repo/github-config/',
          },
          {
            from: '/docs/development-lifecycle/gitsync/connect-to-git-repo/ssh/gitsync-config/',
            to: '/docs/development-lifecycle/gitsync/connect-to-git-repo/github-config/',
          },
          {
            from: '/docs/development-lifecycle/gitsync/connect-to-git-repo/ssh/ssh-config/',
            to: '/docs/development-lifecycle/gitsync/overview/',
          },
          {
            from: '/docs/development-lifecycle/gitsync/delete-gitsync/',
            to: '/docs/development-lifecycle/gitsync/overview/',
          },
        ],
      },
    ],
  ],
};
