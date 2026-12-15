import { useEffect } from 'react';
import {
  Accessibility,
  ArrowLeft,
  Cookie,
  FileText,
  Home,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { VerluneLogo } from './VerluneLogo';

export type LegalDocumentType =
  | 'privacy'
  | 'terms'
  | 'cookies'
  | 'attribution'
  | 'accessibility';

interface LegalDocumentPageProps {
  documentType: LegalDocumentType;
  onNavigate: (path: string) => void;
}

const LAST_UPDATED = '14 December 2026';

const LEGAL_TABS: {
  type: LegalDocumentType;
  label: string;
  path: string;
}[] = [
  { type: 'privacy', label: 'Privacy Policy', path: '/privacy' },
  { type: 'terms', label: 'Terms of Service', path: '/terms' },
  { type: 'cookies', label: 'Cookies & Storage', path: '/cookies' },
  { type: 'attribution', label: 'Attributions & Copyright', path: '/attribution' },
  { type: 'accessibility', label: 'Accessibility', path: '/accessibility' },
];

const DOC_META: Record<
  LegalDocumentType,
  { title: string; eyebrow: string; pageTitle: string }
> = {
  privacy: {
    title: 'Privacy Policy',
    eyebrow: 'Privacy & Data Handling',
    pageTitle: 'Privacy Policy — Verlune',
  },
  terms: {
    title: 'Terms of Service',
    eyebrow: 'Terms Governing Use',
    pageTitle: 'Terms of Service — Verlune',
  },
  cookies: {
    title: 'Cookies & Local Storage Policy',
    eyebrow: 'Browser Storage Transparency',
    pageTitle: 'Cookies & Local Storage — Verlune',
  },
  attribution: {
    title: 'Third-Party Attributions, Copyright & Trademarks',
    eyebrow: 'Sources, Rights & Takedowns',
    pageTitle: 'Attributions & Copyright — Verlune',
  },
  accessibility: {
    title: 'Accessibility Statement',
    eyebrow: 'Inclusive Listening Commitment',
    pageTitle: 'Accessibility — Verlune',
  },
};

function renderDocumentIcon(documentType: LegalDocumentType) {
  switch (documentType) {
    case 'privacy':
      return <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />;
    case 'terms':
      return <FileText className="h-4 w-4 text-sky-400" aria-hidden="true" />;
    case 'cookies':
      return <Cookie className="h-4 w-4 text-amber-400" aria-hidden="true" />;
    case 'attribution':
      return <Scale className="h-4 w-4 text-indigo-300" aria-hidden="true" />;
    case 'accessibility':
      return <Accessibility className="h-4 w-4 text-teal-300" aria-hidden="true" />;
  }
}

export function LegalDocumentPage({
  documentType,
  onNavigate,
}: LegalDocumentPageProps) {
  const meta = DOC_META[documentType];

  useEffect(() => {
    const prevTitle = document.title;
    document.title = meta.pageTitle;

    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
      const target = document.getElementById(hash);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    return () => {
      document.title = prevTitle;
    };
  }, [documentType, meta.pageTitle]);

  return (
    <div className="verlune-diagnostics-standalone min-h-screen bg-[#070709] text-white antialiased selection:bg-white/20 selection:text-white">
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            aria-label="Verlune homepage"
            className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
          >
            <VerluneLogo variant="wordmark" className="h-8" />
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Homepage</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/listen')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Player</span>
            </button>
          </div>
        </header>

        {/* Governance Document Switcher */}
        <nav
          aria-label="Legal and governance documents"
          className="mt-5 flex flex-wrap items-center gap-1.5 border-b border-white/10 pb-4"
        >
          {LEGAL_TABS.map((tab) => {
            const isActive = tab.type === documentType;
            return (
              <a
                key={tab.type}
                href={tab.path}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(tab.path);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex min-h-[40px] sm:min-h-[32px] items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#070709]'
                    : 'text-[#9CA3AF] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {tab.label}
              </a>
            );
          })}
        </nav>

        {/* Document Heading */}
        <div className="mt-8 space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
            {renderDocumentIcon(documentType)}
            <span>{meta.eyebrow}</span>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
            {meta.title}
          </h1>
          <p className="text-xs font-mono-tabular text-[#9CA3AF]">
            Effective &amp; Last Updated: {LAST_UPDATED}
          </p>
        </div>

        {/* Document Body */}
        {documentType === 'privacy' && (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Overview
              </h2>
              <p>
                Verlune (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the Service&rdquo;) is a browser-based unified listening studio designed for lossless local audio playback, home UPnP/DLNA network libraries, live global internet radio, RSS podcasts, audiobooks, and optional user-connected streaming services. We minimise data collection and keep your local music library strictly on your device.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Information We Process
              </h2>
              <ul className="list-disc space-y-2.5 pl-5 text-white/75">
                <li>
                  <strong className="text-white">Local Audio Files &amp; Folders:</strong> Audio files (FLAC, WAV, ALAC, MP3, M4B), folders, and embedded artwork you open in Verlune are decoded and played exclusively inside your browser via the Web Audio API. Your audio files are never uploaded to Verlune servers (except temporary local-network staging when you explicitly cast a local file to a Google Cast speaker on your LAN).
                </li>
                <li>
                  <strong className="text-white">Account &amp; Cloud Sync (Optional Google Sign-In):</strong> If you choose to sign in via our PocketBase backend (<span className="font-mono-tabular text-xs text-white/90">pb.verlune.stream</span>), we store your email address, display name, profile avatar URL, saved favourite radio stations, playlists, playback queue, listening history, and optional UPnP/DLNA desktop bridge credentials so your setup syncs across your devices.
                </li>
                <li>
                  <strong className="text-white">Spotify Integration (Optional):</strong> If you connect a Spotify account using OAuth 2.0 PKCE, Verlune accesses only the scopes you approve (profile, playback state/control, saved library, and playlists) to browse and control Spotify playback inside Verlune. Access tokens are used strictly for your authenticated session and are never sold or shared with third parties.
                </li>
                <li>
                  <strong className="text-white">Optional Scrobbling &amp; Personal Servers:</strong> If you explicitly enable Last.fm or ListenBrainz scrobbling, or connect a self-hosted Audiobookshelf server or Mixcloud public handle, Verlune transmits only the metadata or credentials required to talk to those services at your request.
                </li>
                <li>
                  <strong className="text-white">Live Radio, Spoken Word &amp; Metadata Lookups:</strong> When browsing radio, podcasts, or enriching track information, your browser or our relay may query public directories (Radio Browser, BBC live track feeds, iTunes Search, MusicBrainz, Cover Art Archive, LRCLIB, Wikipedia REST API, LibriVox, and Internet Archive) using track titles, artist names, RSS URLs, or station identifiers. Approximate country detection is used only to populate local radio shelves on first load.
                </li>
                <li>
                  <strong className="text-white">Bug Reports &amp; Feature Requests:</strong> If you submit a report via the in-app feedback form, we store the category, title, description, optional contact email you choose to enter, and basic non-identifying technical context (active page path and browser viewport dimensions) so the Verlune team can triage and resolve issues.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. How We Use Information &amp; Legal Bases
              </h2>
              <p>
                We process the information above solely to perform the playback and sync services you request (contractual necessity), maintain stream relay security and prevent abuse such as rate-limit evasion (legitimate interests), and act on optional integrations or feedback you explicitly submit (consent). We do not sell personal data, run behavioural advertising, or build cross-site tracking profiles.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Third-Party Services &amp; Direct Streams
              </h2>
              <p>
                Connecting optional third-party services (such as Google Sign-In, Spotify Web API / Web Playback SDK, YouTube embeds, Mixcloud, SoundCloud, Google Cast, Last.fm, ListenBrainz, or external internet radio and podcast hosts) is subject to those providers&rsquo; respective privacy policies. When Verlune streams HTTPS internet radio or podcast audio directly in your browser, the external broadcaster receives standard HTTP request headers (such as IP address and browser user agent) directly from your device.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Browser Storage &amp; Cookies
              </h2>
              <p>
                Verlune uses strictly functional browser storage (<span className="font-mono-tabular text-xs text-white/90">localStorage</span>, <span className="font-mono-tabular text-xs text-white/90">IndexedDB</span>, and Service Worker caching) for preferences, offline caches, and session state—never advertising cookies. See our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/cookies')}
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  Cookies &amp; Local Storage Policy
                </button>{' '}
                for a full inventory.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                6. Your Rights, Data Retention &amp; Revocation
              </h2>
              <ul className="list-disc space-y-2 pl-5 text-white/75">
                <li>
                  Depending on your jurisdiction (including the UK GDPR, EU GDPR, and California CCPA/CPRA), you have the right to request access to, correction of, portability of, or deletion of personal data stored in your optional synced account or feedback submissions.
                </li>
                <li>
                  Local preferences, cached station artwork, and offline audio live in your browser&rsquo;s storage and can be cleared at any time through browser site settings.
                </li>
                <li>
                  You may disconnect Spotify at any time inside Verlune Settings or revoke access directly on your Spotify Account Apps page or Google Account Security settings.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                7. Security &amp; Contact
              </h2>
              <p>
                Cloud sync, feedback submissions, and OAuth flows run over HTTPS. Server-side relays enforce strict URL validation, private-network isolation, and per-IP concurrency limits. Database collections enforce row-level ownership rules so authenticated listeners can only read and modify their own records, while feedback triage is restricted strictly to the verified application owner.
              </p>
              <p>
                For privacy inquiries, data export requests, or account deletion requests, contact{' '}
                <a
                  href="mailto:privacy@verlune.app"
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  privacy@verlune.app
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {documentType === 'terms' && (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Acceptance of Terms
              </h2>
              <p>
                By accessing or using Verlune (&ldquo;the Service&rdquo;), you agree to be bound by these Terms of Service and our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/privacy')}
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  Privacy Policy
                </button>
                . If you do not agree, please discontinue use of the Service.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Permitted Personal Use &amp; Audio Content
              </h2>
              <p>
                Verlune is a personal, non-commercial media player interface. You retain all rights to local audio files and private network libraries (UPnP/DLNA, Audiobookshelf) you load into the player and are solely responsible for ensuring you have the legal right to play or stream any content accessed through Verlune. Public internet radio streams, RSS podcast feeds, album artwork, and lyrics are provided by external broadcasters, publishers, and public directories; Verlune does not host, re-broadcast, own, or guarantee continuous availability of external media.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Third-Party Streaming &amp; API Integrations
              </h2>
              <p>
                Certain optional features integrate with third-party platforms, including Spotify (via the official Spotify Web API and Web Playback SDK), YouTube (via official YouTube embeds/APIs), Mixcloud, SoundCloud, Google Sign-In, Google Cast, Last.fm, and ListenBrainz. Use of those integrations may require an active account or subscription with the respective provider (for example, Spotify Premium for browser-based Spotify Web Playback) and remains governed by each provider&rsquo;s own terms of service. By using YouTube features inside Verlune, you also agree to be bound by the YouTube Terms of Service. Verlune is an independent application and is not affiliated with, endorsed by, or sponsored by Spotify AB, Google LLC, Apple Inc., Mixcloud, SoundCloud, the BBC, or any listed broadcaster.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Fair Use, Bridge Security &amp; Service Protection
              </h2>
              <p>
                You agree not to abuse, scrape, reverse-engineer for unauthorized redistribution, overload, or circumvent rate limits or concurrency protections on Verlune&rsquo;s API endpoints, feedback endpoints, or audio relays, and not to use the Service to proxy unauthorized traffic or probe private network addresses. You are responsible for safeguarding any local UPnP/DLNA bridge tokens or personal server credentials you generate. We may throttle or block abusive traffic to protect service stability for all listeners.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Feedback &amp; Feature Suggestions
              </h2>
              <p>
                If you submit bug reports or feature ideas through Verlune&rsquo;s feedback tool, you grant us a non-exclusive, royalty-free right to use those suggestions to improve the Service without obligation or compensation.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                6. Intellectual Property &amp; Copyright Complaints
              </h2>
              <p>
                The Verlune name, wordmark, visual interface, and original source code remain the intellectual property of Verlune. All third-party audio, artwork, metadata, and trademarks remain the property of their respective rights holders. To submit a copyright or takedown notice, please review our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/attribution#copyright')}
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  Attributions &amp; Copyright Policy
                </button>
                .
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                7. Disclaimer of Warranties &amp; Limitation of Liability
              </h2>
              <p>
                The Service is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or uninterrupted playback. To the maximum extent permitted by applicable law, Verlune and its contributors shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the Service or third-party streams. Nothing in these terms limits liability that cannot lawfully be excluded under applicable consumer law.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                8. Changes &amp; Contact
              </h2>
              <p>
                We may update these Terms of Service as Verlune evolves; the effective date at the top of this page reflects the latest revision. Continued use after updates take effect constitutes acceptance of the revised terms. Questions may be sent to{' '}
                <a
                  href="mailto:support@verlune.app"
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  support@verlune.app
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {documentType === 'cookies' && (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Zero Advertising or Cross-Site Tracking Cookies
              </h2>
              <p>
                Verlune does not deploy third-party advertising cookies, retargeting pixels, or behavioural analytics cookies. We rely on strictly necessary and user-requested browser storage mechanisms so your player works reliably across reloads and offline sessions.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Inventory of Browser Storage Used by Verlune
              </h2>
              {/* Mobile stacked storage inventory (zero horizontal overflow) */}
              <div className="sm:hidden divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.02] px-4">
                {[
                  {
                    name: 'localStorage',
                    category: 'Strictly Functional',
                    purpose:
                      'Stores playback volume, EQ/DSP presets, theme and Car/Kiosk preferences, saved favourite radio stations, recent searches, optional Mixcloud username, and OAuth PKCE session state.',
                  },
                  {
                    name: 'IndexedDB',
                    category: 'User-Requested Local Data',
                    purpose:
                      'Persists local folder handles (File System Access API), parsed track metadata caches, and audio/artwork items you explicitly save for offline playback.',
                  },
                  {
                    name: 'Service Worker Cache',
                    category: 'Strictly Necessary (PWA)',
                    purpose:
                      'Caches core web application assets when installed as a Progressive Web App (PWA) so Verlune launches quickly into /listen.',
                  },
                  {
                    name: 'Session Auth Storage',
                    category: 'Authentication',
                    purpose:
                      'Maintains your optional PocketBase sign-in token or connected Spotify OAuth session strictly until you sign out or revoke access.',
                  },
                ].map((row) => (
                  <div key={row.name} className="py-3.5 space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono-tabular text-xs font-semibold text-white">
                        {row.name}
                      </span>
                      <span className="text-[11px] text-[#9CA3AF]">{row.category}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-white/75">{row.purpose}</p>
                  </div>
                ))}
              </div>

              {/* Tablet & desktop storage table */}
              <div className="hidden sm:block overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-white/[0.04] text-[#CBD5E1]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Storage Mechanism</th>
                      <th className="px-4 py-3 font-semibold">Purpose</th>
                      <th className="px-4 py-3 font-semibold">Category</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-white/75">
                    <tr>
                      <td className="px-4 py-3 font-mono-tabular text-white whitespace-nowrap">
                        localStorage
                      </td>
                      <td className="px-4 py-3">
                        Stores playback volume, EQ/DSP presets, theme and Car/Kiosk preferences, saved favourite radio stations, recent searches, optional Mixcloud username, and OAuth PKCE session state.
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">Strictly Functional</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono-tabular text-white whitespace-nowrap">
                        IndexedDB
                      </td>
                      <td className="px-4 py-3">
                        Persists local folder handles (File System Access API), parsed track metadata caches, and audio/artwork items you explicitly save for offline playback.
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">User-Requested Local Data</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono-tabular text-white whitespace-nowrap">
                        Service Worker Cache
                      </td>
                      <td className="px-4 py-3">
                        Caches core web application assets when installed as a Progressive Web App (PWA) so Verlune launches quickly into <span className="font-mono-tabular">/listen</span>.
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">Strictly Necessary (PWA)</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono-tabular text-white whitespace-nowrap">
                        Session Auth Storage
                      </td>
                      <td className="px-4 py-3">
                        Maintains your optional PocketBase sign-in token or connected Spotify OAuth session strictly until you sign out or revoke access.
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">Authentication</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Third-Party Embedded Media
              </h2>
              <p>
                If you explicitly choose to play embedded media from third-party platforms (such as YouTube, Spotify Web Playback SDK, Mixcloud, or SoundCloud) or initiate Google Cast / Google Sign-In, those third-party providers may set cookies or read storage within their own domains under their respective privacy and cookie policies. Verlune does not load third-party playback SDK cookies until you interact with or connect those services.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Managing &amp; Clearing Local Storage
              </h2>
              <p>
                You remain in full control of all locally stored data. You can disconnect integrations or clear caches inside Verlune Settings, or clear cookies, <span className="font-mono-tabular text-xs text-white/90">localStorage</span>, and <span className="font-mono-tabular text-xs text-white/90">IndexedDB</span> at any time via your browser&rsquo;s site-data settings.
              </p>
            </section>
          </article>
        )}

        {documentType === 'attribution' && (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Independent Application &amp; Trademark Notice
              </h2>
              <p>
                Verlune is an independent web media player. All product names, logos, service marks, broadcast names, album covers, and trademarks appearing in the application are the property of their respective owners. Reference to or integration with any platform does not imply affiliation, sponsorship, or endorsement by Spotify AB, Google LLC, Apple Inc., YouTube, Mixcloud, SoundCloud, the BBC, or any listed radio station or publisher.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Streaming, Radio &amp; Public Data Attributions
              </h2>
              <ul className="list-disc space-y-2.5 pl-5 text-white/75">
                <li>
                  <strong className="text-white">Spotify Web API &amp; Web Playback SDK:</strong> Spotify catalogue metadata, artwork, and playback controls are supplied by Spotify AB under the Spotify Developer Terms when a listener connects their own account.
                </li>
                <li>
                  <strong className="text-white">YouTube, Mixcloud &amp; SoundCloud:</strong> External show discovery and playback rely on official public APIs and embedded players subject to each platform&rsquo;s terms and creator rights.
                </li>
                <li>
                  <strong className="text-white">Radio Browser &amp; Global Broadcasters:</strong> The public radio station directory is sourced from the community-maintained Radio Browser database (<span className="font-mono-tabular text-xs text-white/90">radio-browser.info</span>). Audio streams, station artwork, and live now-playing segments (including BBC Radio services) remain the property of their respective broadcasters.
                </li>
                <li>
                  <strong className="text-white">MusicBrainz &amp; Cover Art Archive:</strong> Release metadata and high-resolution cover art lookups utilise the MetaBrainz Foundation&rsquo;s open MusicBrainz and Cover Art Archive projects (CC0 / open community datasets).
                </li>
                <li>
                  <strong className="text-white">LRCLIB &amp; Wikipedia:</strong> Time-synced lyrics are queried from LRCLIB, and contextual artist/album notes are retrieved from the Wikipedia REST API under the Creative Commons Attribution-ShareAlike 4.0 International License (CC BY-SA 4.0).
                </li>
                <li>
                  <strong className="text-white">Spoken Word Directories:</strong> Podcast lookups reference the Apple iTunes Search API and publisher-hosted RSS feeds; public-domain audiobooks reference LibriVox and the Internet Archive.
                </li>
              </ul>
            </section>

            <section id="copyright" className="scroll-mt-24 space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Copyright &amp; Takedown (DMCA / UK CDPA) Procedure
              </h2>
              <p>
                Verlune does not host, store, or distribute copyrighted music files or radio broadcasts on its servers. All local audio remains on the listener&rsquo;s device, and all external streams are played directly from third-party broadcasters or authorised streaming platforms.
              </p>
              <p>
                If you are a copyright owner, broadcaster, or authorised agent and believe a directory entry, station listing, or metadata reference displayed in Verlune infringes your rights or should be removed, please email{' '}
                <a
                  href="mailto:legal@verlune.app"
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  legal@verlune.app
                </a>{' '}
                with:
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-white/75">
                <li>Identification of the copyrighted work or broadcast stream claimed to be affected.</li>
                <li>The exact station name, URL, or screen within Verlune where the reference appears.</li>
                <li>Your contact information and a good-faith statement of authority to act on behalf of the rights holder.</li>
              </ul>
              <p className="text-white/75">
                Valid notices are reviewed promptly. For public radio stations listed via Radio Browser, broadcasters may also update or delist their stream URL directly at the upstream directory so changes propagate across all clients.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Open-Source Software Notices
              </h2>
              <p>
                Verlune is built with open-source libraries including React, Framer Motion, HLS.js, Lucide Icons, Tailwind CSS, Express, and the PocketBase JavaScript SDK, each governed by their respective MIT, Apache-2.0, or ISC licenses.
              </p>
            </section>
          </article>
        )}

        {documentType === 'accessibility' && (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Our Commitment
              </h2>
              <p>
                Verlune is designed to be a calm, legible listening environment across desktop, tablet, mobile, living-room displays, and in-car screens. We aim to conform to the Web Content Accessibility Guidelines (WCAG) 2.1 Level AA.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Accessibility Measures Implemented
              </h2>
              <ul className="list-disc space-y-2 pl-5 text-white/75">
                <li>
                  <strong className="text-white">Keyboard &amp; Command Navigation:</strong> Core navigation, carousel controls, modals, and playback shortcuts are keyboard-accessible, with visible <span className="font-mono-tabular text-xs text-white/90">focus-visible</span> indicators and a quick Command Palette (<span className="font-mono-tabular text-xs text-white/90">Ctrl / Cmd + K</span>).
                </li>
                <li>
                  <strong className="text-white">Reduced Motion Support:</strong> Verlune honours the system <span className="font-mono-tabular text-xs text-white/90">prefers-reduced-motion</span> setting, pausing automatic hero slideshows and simplifying transitions to brief fades.
                </li>
                <li>
                  <strong className="text-white">Contrast &amp; Touch Targets:</strong> Text surfaces maintain AA contrast ratios on dark backgrounds, mobile controls meet <span className="font-mono-tabular text-xs text-white/90">44px</span> minimum touch-target sizing, album artwork remains unobstructed on touch devices, and Car Mode provides high-contrast large controls.
                </li>
                <li>
                  <strong className="text-white">Semantic Markup:</strong> Landmarks, headings, ARIA tablists, and accessible button labels are used throughout the homepage and player.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Known Limitations &amp; Feedback
              </h2>
              <p>
                Certain third-party embedded players (such as external YouTube, Mixcloud, or SoundCloud iframes) and audio visualiser canvases are governed in part by external embed accessibility controls. If you encounter any barrier while using Verlune, please let us know via the in-app Report Bug / Request Feature form or email{' '}
                <a
                  href="mailto:support@verlune.app"
                  className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                >
                  support@verlune.app
                </a>{' '}
                so we can address it promptly.
              </p>
            </section>
          </article>
        )}

        {/* Consistent Legal Footer */}
        <footer className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-6 text-xs text-[#9CA3AF] sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Verlune. All rights reserved.</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {LEGAL_TABS.map((tab) => (
              <a
                key={tab.type}
                href={tab.path}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(tab.path);
                }}
                className={`hover:text-white transition-colors ${
                  tab.type === documentType ? 'text-white font-medium' : ''
                }`}
              >
                {tab.label}
              </a>
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
}
