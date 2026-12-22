import React from 'react';
import { useThemeConfig } from '@docusaurus/theme-common';
import { useBaseUrlUtils } from '@docusaurus/useBaseUrl';
import FooterCopyright from '@theme/Footer/Copyright';
import Link from '@docusaurus/Link';
import ThemedImage from '@theme/ThemedImage';
import './Footer.css';

// Column links live in docusaurus.config.js (themeConfig.footer.links).
const socials = [
  {
    label: 'GitHub',
    href: 'https://github.com/ToolJet',
    path: 'M12.0082 1.99997C6.49501 1.99997 2.03809 6.58328 2.03809 12.2535C2.03809 16.786 4.89379 20.6226 8.8554 21.9805C9.35071 22.0826 9.53214 21.7599 9.53214 21.4884C9.53214 21.2507 9.51581 20.4359 9.51581 19.587C6.74235 20.1982 6.1648 18.3647 6.1648 18.3647C5.71909 17.1764 5.05869 16.8709 5.05869 16.8709C4.15093 16.2428 5.12481 16.2428 5.12481 16.2428C6.13174 16.3107 6.66011 17.2953 6.66011 17.2953C7.55133 18.857 8.98744 18.4157 9.5652 18.1441C9.64765 17.482 9.91193 17.0237 10.1925 16.7691C7.98051 16.5314 5.65317 15.6487 5.65317 11.7101C5.65317 10.5897 6.04909 9.67306 6.67643 8.96015C6.57746 8.70557 6.23072 7.65286 6.77562 6.24391C6.77562 6.24391 7.61745 5.97224 9.51561 7.29641C10.3283 7.07196 11.1664 6.95779 12.0082 6.95682C12.8501 6.95682 13.7082 7.07578 14.5007 7.29641C16.399 5.97224 17.2409 6.24391 17.2409 6.24391C17.7858 7.65286 17.4388 8.70557 17.3399 8.96015C17.9837 9.67306 18.3633 10.5897 18.3633 11.7101C18.3633 15.6487 16.036 16.5143 13.8074 16.7691C14.1707 17.0916 14.4842 17.7026 14.4842 18.6703C14.4842 20.0453 14.4678 21.1488 14.4678 21.4882C14.4678 21.7599 14.6495 22.0826 15.1446 21.9807C19.1062 20.6224 21.9619 16.786 21.9619 12.2535C21.9782 6.58328 17.505 1.99997 12.0082 1.99997Z',
  },
  {
    label: 'Slack',
    href: 'https://tooljet.com/slack',
    path: 'M6.21655 14.6433C6.21655 15.8057 5.27782 16.7452 4.11633 16.7452C2.95485 16.7452 2.01611 15.8057 2.01611 14.6433C2.01611 13.4809 2.95485 12.5414 4.11633 12.5414H6.21655V14.6433ZM7.26666 14.6433C7.26666 13.4809 8.2054 12.5414 9.36688 12.5414C10.5284 12.5414 11.4671 13.4809 11.4671 14.6433V19.8981C11.4671 21.0605 10.5284 22 9.36688 22C8.2054 22 7.26666 21.0605 7.26666 19.8981V14.6433Z M9.36668 6.20383C8.20519 6.20383 7.26646 5.26433 7.26646 4.10191C7.26646 2.93949 8.20519 2 9.36668 2C10.5282 2 11.4669 2.93949 11.4669 4.10191V6.20383H9.36668ZM9.36668 7.27071C10.5282 7.27071 11.4669 8.2102 11.4669 9.37262C11.4669 10.535 10.5282 11.4745 9.36668 11.4745H4.10022C2.93873 11.4745 2 10.535 2 9.37262C2 8.2102 2.93873 7.27071 4.10022 7.27071H9.36668Z M17.7838 9.37262C17.7838 8.2102 18.7225 7.27071 19.884 7.27071C21.0455 7.27071 21.9842 8.2102 21.9842 9.37262C21.9842 10.535 21.0455 11.4745 19.884 11.4745H17.7838V9.37262ZM16.7336 9.37262C16.7336 10.535 15.7949 11.4745 14.6334 11.4745C13.4719 11.4745 12.5332 10.535 12.5332 9.37262V4.10191C12.5332 2.93949 13.4719 2 14.6334 2C15.7949 2 16.7336 2.93949 16.7336 4.10191V9.37262V9.37262Z M14.6334 17.7962C15.7949 17.7962 16.7336 18.7357 16.7336 19.8981C16.7336 21.0605 15.7949 22 14.6334 22C13.4719 22 12.5332 21.0605 12.5332 19.8981V17.7962H14.6334ZM14.6334 16.7452C13.4719 16.7452 12.5332 15.8057 12.5332 14.6433C12.5332 13.4809 13.4719 12.5414 14.6334 12.5414H19.8999C21.0614 12.5414 22.0001 13.4809 22.0001 14.6433C22.0001 15.8057 21.0614 16.7452 19.8999 16.7452H14.6334Z',
  },
  {
    label: 'X',
    href: 'https://x.com/ToolJet',
    path: 'M13.8591 10.4694L21.1334 2.00513H19.4096L13.0933 9.35456L8.04854 2.00513H2.22998L9.85868 13.1188L2.22998 21.9949H3.95385L10.624 14.2336L15.9517 21.9949H21.7702L13.8586 10.4694H13.8591ZM11.498 13.2167L10.725 12.11L4.57499 3.30415H7.22275L12.1859 10.4108L12.9589 11.5174L19.4104 20.7549H16.7626L11.498 13.2171V13.2167Z',
  },
  {
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/company/tooljet',
    path: 'M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9.75h4V21H3V9.75Zm6.5 0h3.8v1.55h.06c.53-.95 1.83-1.95 3.76-1.95C21.1 9.35 22 11.9 22 15.2V21h-4v-5.15c0-1.23-.02-2.8-1.75-2.8-1.75 0-2.02 1.33-2.02 2.71V21H9.5V9.75Z',
  },
  {
    label: 'YouTube',
    href: 'https://www.youtube.com/channel/UCf1p2G5Z7fPpvlBPf4l2I1w',
    path: 'M22.5 7.2a2.8 2.8 0 0 0-1.96-1.98C18.8 4.75 12 4.75 12 4.75s-6.8 0-8.54.47A2.8 2.8 0 0 0 1.5 7.2 29 29 0 0 0 1.03 12c0 1.62.15 3.23.47 4.8a2.8 2.8 0 0 0 1.96 1.98c1.74.47 8.54.47 8.54.47s6.8 0 8.54-.47a2.8 2.8 0 0 0 1.96-1.98c.32-1.57.47-3.18.47-4.8 0-1.62-.15-3.23-.47-4.8ZM9.75 15.25v-6.5L15.5 12l-5.75 3.25Z',
  },
];

const newTab = { target: '_blank', rel: 'noopener noreferrer' };

function Footer() {
  const { footer } = useThemeConfig();
  const { withBaseUrl } = useBaseUrlUtils();
  if (!footer) {
    return null;
  }
  const { copyright, links = [], logo } = footer;

  return (
    <footer className="footer tj-footer">
      <div className="tj-footer__inner">
        <div className="tj-footer__top">
          <div className="tj-footer__brand">
            {logo && (
              <Link to="/docs/" className="tj-footer__logo" aria-label="ToolJet docs home">
                <ThemedImage
                  alt={logo.alt}
                  sources={{
                    light: withBaseUrl(logo.src),
                    dark: withBaseUrl(logo.srcDark || logo.src),
                  }}
                />
              </Link>
            )}
            <p>AI-powered apps, built with AI</p>
            <div className="tj-footer__socials">
              {socials.map(({ label, href, path }) => (
                <a key={label} href={href} aria-label={label} title={label} {...newTab}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path fillRule="evenodd" clipRule="evenodd" d={path} />
                  </svg>
                </a>
              ))}
            </div>
          </div>

          <nav className="tj-footer__cols" aria-label="Footer">
            {links.map(({ title, items }) => (
              <div key={title}>
                <p className="tj-footer__title">{title}</p>
                <ul>
                  {items.map(({ label, href }) => (
                    <li key={label}>
                      <a href={href} {...(href.startsWith('mailto:') ? {} : newTab)}>{label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="tj-footer__bottom">
          {/* Also carries the analytics scripts from docusaurus.config.js. */}
          {copyright && <FooterCopyright copyright={copyright} />}
          <div className="tj-footer__legal">
            <a href="https://www.tooljet.com/privacy" {...newTab}>Privacy policy</a>
            <a href="https://www.tooljet.com/terms" {...newTab}>Terms of service</a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default React.memo(Footer);
