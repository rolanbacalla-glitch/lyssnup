import { useEffect } from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';

export type LegalDocumentType = 'privacy' | 'terms';

interface LegalDocumentPageProps {
  documentType: LegalDocumentType;
  onNavigate: (path: string) => void;
}

const LAST_UPDATED = '11 December 2026';

export function LegalDocumentPage({
  documentType,
  onNavigate,
}: LegalDocumentPageProps) {
  const isPrivacy = documentType === 'privacy';

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isPrivacy
      ? 'Privacy Policy — Verlune'
      : 'Terms of Service — Verlune';
    return () => {
      document.title = prevTitle;
    };
  }, [isPrivacy]);

  return (
    <div className="verlune-diagnostics-standalone min-h-screen bg-[#070709] text-white antialiased selection:bg-white/20 selection:text-white">
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div className="flex items-center gap-3">
            <img
              src="/verlune-logo.webp"
              alt="Verlune"
              className="h-9 w-9 rounded-xl border border-white/15 object-cover"
            />
            <div>
              <p className="font-display text-base font-semibold tracking-tight text-white">
                Verlune
              </p>
              <p className="text-xs text-[#9CA3AF]">Spatial Web Media Player</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate(isPrivacy ? '/terms' : '/privacy')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            >
              {isPrivacy ? (
                <>
                  <FileText className="h-3.5 w-3.5" />
                  <span>Terms of Service</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Privacy Policy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to Player</span>
            </button>
          </div>
        </header>

        {/* Document Heading */}
        <div className="mt-8 space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-[#9CA3AF]">
            {isPrivacy ? (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <FileText className="h-4 w-4 text-sky-400" />
            )}
            <span>{isPrivacy ? 'Privacy & Data Handling' : 'Legal Terms'}</span>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
          </h1>
          <p className="text-xs font-mono-tabular text-[#9CA3AF]">
            Effective &amp; Last Updated: {LAST_UPDATED}
          </p>
        </div>

        {/* Document Body */}
        {isPrivacy ? (
          <article className="mt-8 space-y-7 text-sm leading-relaxed text-white/80">
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Overview
              </h2>
              <p>
                Verlune (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the Service&rdquo;) is a browser-based spatial media player designed for local hi-res audio playback, live internet radio, and optional user-connected streaming services. We are committed to minimizing data collection and keeping your local music library strictly on your device.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Information We Process
              </h2>
              <ul className="list-disc space-y-2 pl-5 text-white/75">
                <li>
                  <strong className="text-white">Local Audio Files:</strong> Audio files, folders, and embedded artwork you open in Verlune are decoded and played exclusively inside your browser via the Web Audio API. Your audio files are never uploaded to our servers (except temporary LAN staging when you explicitly cast a local file to a Google Cast speaker on your network).
                </li>
                <li>
                  <strong className="text-white">Account &amp; Cloud Sync (Optional Google Sign-In):</strong> If you choose to sign in with Google via our PocketBase authentication backend, we store your email address, display name, profile avatar URL, saved favourite radio stations, playlists, playback queue, and listening history so your preferences sync across devices.
                </li>
                <li>
                  <strong className="text-white">Spotify Integration (Optional):</strong> If you connect a Spotify account using OAuth 2.0 PKCE, Verlune accesses only the scopes you approve (profile, playback state/control, saved library, and playlists) to play and control Spotify tracks inside the player. Tokens are stored strictly for your authenticated session and are never sold or shared with third parties.
                </li>
                <li>
                  <strong className="text-white">Live Radio &amp; Metadata Lookups:</strong> When playing live radio or enriching track metadata, your browser or our proxy may query public directories (such as Radio Browser, iTunes Search, MusicBrainz, and LRCLIB) using track titles, artist names, or station URLs. Approximate country detection is used only to populate local radio stations on first load.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. How We Use Information
              </h2>
              <p>
                We use the data above solely to deliver core playback, synchronize your personal library preferences across your own devices, maintain stream reliability, and prevent abuse of our audio relay endpoints (including temporary IP-based rate and concurrency limits). We do not sell personal data, serve behavioural advertising, or build cross-site tracking profiles.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Third-Party Services &amp; APIs
              </h2>
              <p>
                Connecting optional third-party services (such as Google Sign-In, Spotify Web API / Web Playback SDK, Google Cast, or external internet radio broadcasters) is subject to those providers&rsquo; respective privacy policies. When Verlune streams HTTPS internet radio directly in your browser, the station broadcaster receives standard HTTP request headers (such as IP address and browser user agent) directly from your device.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Data Retention, Deletion &amp; Revocation
              </h2>
              <ul className="list-disc space-y-2 pl-5 text-white/75">
                <li>
                  Local preferences, cached station artwork, and offline items live in your browser&rsquo;s storage and can be cleared at any time through browser settings.
                </li>
                <li>
                  You may disconnect Spotify at any time from Settings or revoke Verlune&rsquo;s access directly in your Spotify Account Apps page or Google Account Security settings.
                </li>
                <li>
                  You may request deletion of your synced cloud account records at any time by signing out and contacting us at the address below.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                6. Security
              </h2>
              <p>
                All cloud sync and OAuth flows run over HTTPS. Server-side stream relays enforce strict URL validation, private-network isolation, and per-IP concurrency limits. Database collections enforce row-level ownership rules so authenticated users can only read and modify their own records.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                7. Contact
              </h2>
              <p>
                For privacy inquiries, data access requests, or account deletion requests, please contact{' '}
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
        ) : (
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
                2. Permitted Use &amp; Audio Content
              </h2>
              <p>
                Verlune is a personal media player interface. You retain all rights to local audio files you load into the player and are solely responsible for ensuring you have the legal right to play or stream any content accessed through Verlune. Public internet radio streams, album artwork, and lyrics are provided by third-party broadcasters and public metadata directories; Verlune does not host, own, or guarantee the continuous availability of external radio streams.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Third-Party Streaming Integrations
              </h2>
              <p>
                Certain features integrate with third-party platforms such as Spotify (via the official Spotify Web API and Web Playback SDK), Google Sign-In, and Google Cast. Use of those integrations requires an active account with the respective provider (for example, Spotify Premium for browser-based Spotify Web Playback) and remains governed by that provider&rsquo;s terms of service. Verlune is an independent application and is not affiliated with, endorsed by, or sponsored by Spotify AB, Google LLC, or any listed radio broadcaster.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Fair Use &amp; Service Protection
              </h2>
              <p>
                You agree not to abuse, scrape, overload, or circumvent rate limits or concurrency protections on Verlune&rsquo;s API endpoints or audio relay proxies, and not to use the Service to proxy unauthorized traffic or access private network addresses. We may throttle or block abusive traffic to preserve service stability for all listeners.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Disclaimer of Warranties &amp; Limitation of Liability
              </h2>
              <p>
                The Service is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or uninterrupted playback. To the maximum extent permitted by applicable law, Verlune and its contributors shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the Service or third-party streams.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                6. Changes to These Terms
              </h2>
              <p>
                We may update these Terms of Service as Verlune evolves. Continued use of the Service after updates take effect constitutes acceptance of the revised terms.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                7. Contact
              </h2>
              <p>
                Questions regarding these Terms of Service may be directed to{' '}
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

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-6 text-xs text-[#9CA3AF]">
          <span>© {new Date().getFullYear()} Verlune. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/privacy')}
              className={`hover:text-white transition-colors ${isPrivacy ? 'text-white font-medium' : ''}`}
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/terms')}
              className={`hover:text-white transition-colors ${!isPrivacy ? 'text-white font-medium' : ''}`}
            >
              Terms of Service
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
