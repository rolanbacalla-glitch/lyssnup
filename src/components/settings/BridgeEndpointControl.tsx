import { memo, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Pencil, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  analyzeBridgeUrl,
  getUserBridgeCredential,
  maskBridgeToken,
  stripBridgeTokenFromUrl,
  urlContainsEmbeddedToken,
  type UserBridgeCredential,
} from '../../services/upnpBridgeCredentials';

export interface BridgeEndpointControlProps {
  id: string;
  label?: string;
  wsUrl: string;
  authUser?: { id: string; email: string; name?: string } | null;
  credentialVersion?: number;
  placeholder?: string;
  disabled?: boolean;
  isServerManaged?: boolean;
  showReconnectButton?: boolean;
  reconnectLabel?: string;
  onUrlInput: (rawOrCleanUrl: string) => void;
  onUrlCommit: (rawOrCleanUrl: string, options?: { reconnect?: boolean }) => void;
  onSetCustomToken?: (endpointUrl: string, token: string) => void;
  onRotateToken?: (endpointUrl: string) => void;
}

const SOURCE_LABELS: Record<UserBridgeCredential['source'], string> = {
  extracted: 'Imported from URL',
  generated: 'Auto-created',
  manual: 'Custom token',
  synced: 'Synced to account',
};

export const BridgeEndpointControl = memo(function BridgeEndpointControl({
  id,
  label = 'Network bridge WebSocket address',
  wsUrl,
  authUser = null,
  credentialVersion = 0,
  placeholder = 'ws://localhost:8080/upnp',
  disabled = false,
  isServerManaged = false,
  showReconnectButton = true,
  reconnectLabel = 'Reconnect',
  onUrlInput,
  onUrlCommit,
  onSetCustomToken,
  onRotateToken,
}: BridgeEndpointControlProps) {
  const [draftUrl, setDraftUrl] = useState<string>(() => stripBridgeTokenFromUrl(wsUrl));
  const [copiedToken, setCopiedToken] = useState(false);
  const [isEditingToken, setIsEditingToken] = useState(false);
  const [customTokenInput, setCustomTokenInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraftUrl(stripBridgeTokenFromUrl(wsUrl));
  }, [wsUrl]);

  const analysis = useMemo(() => analyzeBridgeUrl(draftUrl), [draftUrl]);

  const activeCredential = useMemo(() => {
    // Re-read when user, URL, or credentialVersion changes
    void credentialVersion;
    const lookupUrl = analysis.isValid ? analysis.cleanUrl : stripBridgeTokenFromUrl(wsUrl);
    if (!lookupUrl) return null;
    return getUserBridgeCredential(authUser?.id ?? null, lookupUrl);
  }, [analysis.cleanUrl, analysis.isValid, authUser?.id, credentialVersion, wsUrl]);

  const ownerLabel = authUser?.email || authUser?.name || 'this device profile';

  const handleInputChange = (rawValue: string) => {
    if (urlContainsEmbeddedToken(rawValue)) {
      const stripped = stripBridgeTokenFromUrl(rawValue);
      setDraftUrl(stripped);
      onUrlInput(rawValue);
      setNotice('Token removed from URL and attached to your account.');
      return;
    }
    setNotice(null);
    setDraftUrl(rawValue);
    onUrlInput(rawValue);
  };

  const handleCommit = (reconnect: boolean) => {
    const trimmed = draftUrl.trim();
    if (!trimmed) return;
    const checked = analyzeBridgeUrl(trimmed);
    if (!checked.isValid) {
      setNotice(
        checked.unsafeScheme
          ? 'Unsupported URL scheme. Enter a ws:// or wss:// bridge address.'
          : 'Enter a valid bridge address (e.g. ws://localhost:8080/upnp).'
      );
      return;
    }
    setDraftUrl(checked.cleanUrl);
    setNotice(null);
    onUrlCommit(trimmed, { reconnect });
  };

  const handleCopyToken = async () => {
    if (!activeCredential?.token) return;
    try {
      await navigator.clipboard.writeText(activeCredential.token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      setNotice('Could not copy token to clipboard.');
    }
  };

  const handleSaveCustomToken = (e: FormEvent) => {
    e.preventDefault();
    const trimmedToken = customTokenInput.trim();
    const targetUrl = analysis.isValid ? analysis.cleanUrl : stripBridgeTokenFromUrl(wsUrl);
    if (!trimmedToken || !targetUrl || !onSetCustomToken) return;
    onSetCustomToken(targetUrl, trimmedToken);
    setCustomTokenInput('');
    setIsEditingToken(false);
    setNotice('Custom bridge token saved to your account.');
  };

  const handleRotate = () => {
    const targetUrl = analysis.isValid ? analysis.cleanUrl : stripBridgeTokenFromUrl(wsUrl);
    if (!targetUrl || !onRotateToken) return;
    onRotateToken(targetUrl);
    setNotice('Generated a fresh bridge token for this address.');
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-xs font-medium text-[#D1D5DB]">
          {label}
        </label>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            id={id}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={draftUrl}
            readOnly={isServerManaged}
            aria-readonly={isServerManaged || undefined}
            onChange={(e) => {
              if (isServerManaged) return;
              handleInputChange(e.target.value);
            }}
            onBlur={() => {
              if (isServerManaged) return;
              handleCommit(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!isServerManaged) {
                  handleCommit(true);
                }
              }
            }}
            placeholder={placeholder}
            disabled={disabled}
            className={`flex-1 min-h-[44px] sm:min-h-[38px] rounded-xl bg-black/45 border border-white/15 px-3.5 py-2 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none disabled:opacity-60 ${
              isServerManaged ? 'opacity-80 cursor-default select-all' : ''
            }`}
          />
          {showReconnectButton && (
            <button
              type="button"
              disabled={disabled || !analysis.isValid}
              onClick={() => handleCommit(true)}
              className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <span>{reconnectLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* Per-user attached token strip (kept strictly out of the URL input) */}
      {isServerManaged ? (
        <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] px-3.5 py-2.5">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-xs font-medium text-emerald-200 leading-relaxed">
              Managed automatically by server — no token editing required
            </p>
          </div>
        </div>
      ) : (
      <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-medium text-white">
                  {activeCredential ? 'Bridge token attached' : 'Bridge token ready'}
                </span>
                <span aria-hidden="true" className="text-white/30">
                  ·
                </span>
                <span className="font-mono-tabular text-[#D1D5DB]">
                  {activeCredential ? maskBridgeToken(activeCredential.token) : 'Auto-created on connect'}
                </span>
                {activeCredential && (
                  <>
                    <span aria-hidden="true" className="text-white/30">
                      ·
                    </span>
                    <span className="text-[#9CA3AF]">
                      {SOURCE_LABELS[activeCredential.source]}
                    </span>
                  </>
                )}
              </div>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                Bound to {ownerLabel} — kept off the address bar so editing the URL never drops credentials.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {activeCredential && (
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                {copiedToken ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedToken ? 'Copied' : 'Copy token'}</span>
              </button>
            )}

            {onSetCustomToken && (
              <button
                type="button"
                onClick={() => setIsEditingToken((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>{isEditingToken ? 'Cancel' : 'Set token'}</span>
              </button>
            )}

            {onRotateToken && (
              <button
                type="button"
                disabled={!analysis.isValid}
                onClick={handleRotate}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Rotate</span>
              </button>
            )}
          </div>
        </div>

        {isEditingToken && onSetCustomToken && (
          <form
            onSubmit={handleSaveCustomToken}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-white/10"
          >
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]" />
              <input
                type="password"
                autoComplete="new-password"
                value={customTokenInput}
                onChange={(e) => setCustomTokenInput(e.target.value)}
                placeholder="Paste your bridge VERLUNE_BRIDGE_TOKEN…"
                className="w-full min-h-[40px] sm:min-h-[36px] rounded-lg bg-black/50 border border-white/15 pl-8 pr-3 py-1.5 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!customTokenInput.trim() || !analysis.isValid}
              className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              Save token
            </button>
          </form>
        )}

        {notice && (
          <p className="text-xs text-emerald-300 leading-relaxed" role="status">
            {notice}
          </p>
        )}
      </div>
      )}
    </div>
  );
});
