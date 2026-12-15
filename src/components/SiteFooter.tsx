import { memo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { VerluneLogo } from './VerluneLogo';

export type GovernanceRoutePath =
  | '/privacy'
  | '/terms'
  | '/cookies'
  | '/attribution'
  | '/attribution#copyright'
  | '/accessibility';

export interface SiteFooterProps {
  primaryCtaLabel?: string;
  onStartListening?: () => void;
  onExploreTour?: () => void;
  onOpenInstall?: () => void;
  onOpenFeedback?: () => void;
  onNavigateLegal?: (path: GovernanceRoutePath) => void;
  onNavigateHome?: (hash?: string) => void;
  isOnHomepage?: boolean;
}

type MobileAccordionKey = 'product' | 'governance' | 'support';

const PRODUCT_SECTIONS: { label: string; hash: string }[] = [
  { label: 'Listening Scenarios', hash: '#listening-scenarios' },
  { label: 'Core Capabilities', hash: '#capabilities' },
  { label: 'Every Screen', hash: '#every-screen' },
];

const GOVERNANCE_LINKS: { label: string; path: GovernanceRoutePath }[] = [
  { label: 'Privacy Policy', path: '/privacy' },
  { label: 'Terms of Service', path: '/terms' },
  { label: 'Cookies & Local Storage', path: '/cookies' },
  { label: 'Attributions & Copyright', path: '/attribution' },
  { label: 'Accessibility', path: '/accessibility' },
];

export const SiteFooter = memo(function SiteFooter({
  primaryCtaLabel = 'Start Listening',
  onStartListening,
  onExploreTour,
  onOpenInstall,
  onOpenFeedback,
  onNavigateLegal,
  onNavigateHome,
  isOnHomepage = true,
}: SiteFooterProps) {
  const currentYear = new Date().getFullYear();
  const [openMobileGroup, setOpenMobileGroup] = useState<MobileAccordionKey | null>('governance');

  const toggleMobileGroup = (key: MobileAccordionKey) => {
    setOpenMobileGroup((prev) => (prev === key ? null : key));
  };

  const handleLegalClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    path: GovernanceRoutePath
  ) => {
    if (onNavigateLegal) {
      e.preventDefault();
      onNavigateLegal(path);
    }
  };

  const handleSectionClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    hash: string
  ) => {
    if (!isOnHomepage && onNavigateHome) {
      e.preventDefault();
      onNavigateHome(hash);
    }
  };

  const renderProductList = (isMobileList: boolean) => (
    <ul className={isMobileList ? 'divide-y divide-white/[0.06] pb-2' : 'space-y-2.5'}>
      {onStartListening && (
        <li>
          <button
            type="button"
            onClick={onStartListening}
            className={`text-left text-[#CBD5E1] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            {primaryCtaLabel}
          </button>
        </li>
      )}
      {PRODUCT_SECTIONS.map((item) => (
        <li key={item.hash}>
          <a
            href={isOnHomepage ? item.hash : `/${item.hash}`}
            onClick={(e) => handleSectionClick(e, item.hash)}
            className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            {item.label}
          </a>
        </li>
      ))}
      {onExploreTour && (
        <li>
          <button
            type="button"
            onClick={onExploreTour}
            className={`text-left text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            Feature Tour
          </button>
        </li>
      )}
      {onOpenInstall && (
        <li>
          <button
            type="button"
            onClick={onOpenInstall}
            className={`text-left text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            Install Desktop &amp; Mobile App
          </button>
        </li>
      )}
    </ul>
  );

  const renderGovernanceList = (isMobileList: boolean) => (
    <ul className={isMobileList ? 'divide-y divide-white/[0.06] pb-2' : 'space-y-2.5'}>
      {GOVERNANCE_LINKS.map((item) => (
        <li key={item.path}>
          <a
            href={item.path}
            onClick={(e) => handleLegalClick(e, item.path)}
            className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            {item.label}
          </a>
        </li>
      ))}
    </ul>
  );

  const renderSupportList = (isMobileList: boolean) => (
    <ul className={isMobileList ? 'divide-y divide-white/[0.06] pb-2' : 'space-y-2.5'}>
      {onOpenFeedback && (
        <li>
          <button
            type="button"
            onClick={onOpenFeedback}
            className={`text-left text-[#CBD5E1] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
              isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
            }`}
          >
            Report Bug / Request Feature
          </button>
        </li>
      )}
      <li>
        <a
          href="/attribution#copyright"
          onClick={(e) => handleLegalClick(e, '/attribution#copyright')}
          className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
            isMobileList ? 'flex min-h-[44px] w-full items-center text-sm' : ''
          }`}
        >
          Copyright &amp; Takedown Notice
        </a>
      </li>
      <li>
        <a
          href="mailto:privacy@verlune.app"
          className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
            isMobileList ? 'flex min-h-[44px] w-full items-center text-sm break-all' : ''
          }`}
        >
          Privacy: privacy@verlune.app
        </a>
      </li>
      <li>
        <a
          href="mailto:legal@verlune.app"
          className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
            isMobileList ? 'flex min-h-[44px] w-full items-center text-sm break-all' : ''
          }`}
        >
          Rights &amp; DMCA: legal@verlune.app
        </a>
      </li>
      <li>
        <a
          href="mailto:support@verlune.app"
          className={`text-[#9CA3AF] hover:text-white hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded ${
            isMobileList ? 'flex min-h-[44px] w-full items-center text-sm break-all' : ''
          }`}
        >
          Support: support@verlune.app
        </a>
      </li>
    </ul>
  );

  return (
    <footer
      aria-label="Site footer"
      data-verlune-site-footer="true"
      className="mt-14 sm:mt-16 border-t border-white/10 bg-[#08080a]/75 text-xs text-[#9CA3AF]"
    >
      <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-8 sm:px-8 sm:pt-14 sm:pb-12 lg:px-12">
        {/* Top Brand Row — logo occupies the top section on its own */}
        <div className="mb-6 sm:mb-8">
          <a
            href="/"
            onClick={(e) => {
              if (isOnHomepage) {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              } else if (onNavigateHome) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
            aria-label="Verlune homepage"
            className="inline-flex min-h-[44px] items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
          >
            <VerluneLogo variant="wordmark" className="h-7 opacity-95" />
          </a>
        </div>

        {/* Mobile Brand Summary + Collapsible Touch Accordions (< 640px) */}
        <div className="sm:hidden space-y-6">
          <div className="space-y-2.5">
            <h2 className="font-display text-base font-semibold leading-snug text-white">
              Built for whatever comes next. Just listen.
            </h2>
            <p className="text-xs leading-relaxed text-[#9CA3AF]">
              Verlune is an independent browser-based listening studio for local lossless
              collections, UPnP/DLNA servers, optional streaming integrations, global radio,
              podcasts, and audiobooks. Local audio files are decoded on your device and never
              uploaded to Verlune servers.
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11px] text-[#9CA3AF]">
              <span>No Ad Tracking</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Local-First Playback</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Optional Cloud Sync</span>
            </div>
          </div>

          <div className="divide-y divide-white/10 border-y border-white/10">
            <nav aria-label="Product navigation">
              <button
                type="button"
                aria-expanded={openMobileGroup === 'product'}
                aria-controls="footer-mobile-product"
                onClick={() => toggleMobileGroup('product')}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 py-3 text-left font-display text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
              >
                <span>Listening Room</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-white/70 transition-transform duration-200 ${
                    openMobileGroup === 'product' ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {openMobileGroup === 'product' && (
                <div id="footer-mobile-product">{renderProductList(true)}</div>
              )}
            </nav>

            <nav aria-label="Legal and governance">
              <button
                type="button"
                aria-expanded={openMobileGroup === 'governance'}
                aria-controls="footer-mobile-governance"
                onClick={() => toggleMobileGroup('governance')}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 py-3 text-left font-display text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
              >
                <span>Legal &amp; Governance</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-white/70 transition-transform duration-200 ${
                    openMobileGroup === 'governance' ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {openMobileGroup === 'governance' && (
                <div id="footer-mobile-governance">{renderGovernanceList(true)}</div>
              )}
            </nav>

            <div>
              <button
                type="button"
                aria-expanded={openMobileGroup === 'support'}
                aria-controls="footer-mobile-support"
                onClick={() => toggleMobileGroup('support')}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 py-3 text-left font-display text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
              >
                <span>Support &amp; Rights</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-white/70 transition-transform duration-200 ${
                    openMobileGroup === 'support' ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {openMobileGroup === 'support' && (
                <div id="footer-mobile-support">{renderSupportList(true)}</div>
              )}
            </div>
          </div>
        </div>

        {/* Tablet & Desktop Editorial 4-Column Grid (>= 640px) — all headings top-aligned */}
        <div className="hidden sm:grid sm:grid-cols-2 items-start gap-9 lg:grid-cols-[1.55fr_0.9fr_1fr_1fr] lg:gap-10">
          {/* Column 1: Brand Positioning & Data Handling Summary */}
          <div className="space-y-3 min-w-0">
            <h2 className="font-display text-sm font-semibold leading-snug text-white">
              Built for whatever comes next. Just listen.
            </h2>

            <p className="max-w-[40ch] text-xs leading-relaxed text-[#9CA3AF]">
              Verlune is an independent browser-based listening studio for local lossless
              collections, UPnP/DLNA servers, optional streaming integrations, global radio,
              podcasts, and audiobooks. Local audio files are decoded on your device and never
              uploaded to Verlune servers.
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[11px] text-[#9CA3AF]">
              <span>No Ad Tracking</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Local-First Playback</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Optional Cloud Sync</span>
            </div>
          </div>

          {/* Column 2: Product & Listening Room */}
          <nav aria-label="Product navigation" className="space-y-3 min-w-0">
            <h2 className="font-display text-sm font-semibold leading-snug text-white">
              Listening Room
            </h2>
            {renderProductList(false)}
          </nav>

          {/* Column 3: Legal & Governance */}
          <nav aria-label="Legal and governance" className="space-y-3 min-w-0">
            <h2 className="font-display text-sm font-semibold leading-snug text-white">
              Legal &amp; Governance
            </h2>
            {renderGovernanceList(false)}
          </nav>

          {/* Column 4: Support, Rights & Contact */}
          <div className="space-y-3 min-w-0">
            <h2 className="font-display text-sm font-semibold leading-snug text-white">
              Support &amp; Rights
            </h2>
            {renderSupportList(false)}
          </div>
        </div>

        {/* Bottom Legal Notice, Trademark Independence & Copyright Bar */}
        <div className="mt-8 sm:mt-10 border-t border-white/10 pt-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5 max-w-3xl">
            <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
              Third-party trademarks, broadcast streams, artwork, and catalogue metadata
              belong to their respective owners. Verlune is an independent player interface and
              is not affiliated with, endorsed by, or sponsored by Spotify AB, Google LLC,
              Apple Inc., YouTube, Mixcloud, SoundCloud, the BBC, or any listed radio
              broadcaster.
            </p>
            <p className="text-[11px] leading-relaxed text-[#9CA3AF]/85">
              Public radio directory data is sourced from Radio Browser; metadata and lyrics
              may reference MusicBrainz, Cover Art Archive, iTunes Search, LRCLIB, Wikipedia
              (CC BY-SA 4.0), LibriVox, and Internet Archive.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9CA3AF] shrink-0">
            <span className="font-medium text-[#CBD5E1]">
              © {currentYear} Verlune. All rights reserved.
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
});
