(function () {
  var STORAGE_KEY = 'verlune_debug_logs_v1';
  window.__VERLUNE_APP_MOUNTED__ = false;
  window.__VERLUNE_BOOT_ERRORS__ = [];

  function redactBoot(str, maxLen) {
    if (!str) return '';
    var out = String(str)
      .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
      .replace(/([?&](?:access_token|refresh_token|token|code|state|client_secret|secret|password|auth|api_key|apikey)=)[^&\s#]+/gi, '$1[redacted]')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
    if (maxLen && out.length > maxLen) {
      out = out.slice(0, maxLen) + '... [truncated]';
    }
    return out;
  }

  function persistBootEntry(entry) {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) parsed = [];
      parsed.unshift(entry);
      if (parsed.length > 300) parsed.length = 300;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    } catch (_) {
      // Ignore localStorage failures during boot recovery
    }
    try {
      var body = JSON.stringify({
        severity: entry.severity,
        category: entry.category,
        source: entry.source,
        message: entry.message,
        stack: entry.stack,
        route: entry.route,
        timestamp: entry.timestamp,
        userAgent: navigator.userAgent
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/diagnostics/report', new Blob([body], { type: 'application/json' }));
      } else if (window.fetch) {
        window.fetch('/api/diagnostics/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          keepalive: true
        }).catch(function () {});
      }
    } catch (_) {}
  }

  function recordBootError(source, message, stack) {
    if (window.__VERLUNE_APP_MOUNTED__) return;
    var cleanMsg = redactBoot(message || 'Pre-boot failure', 600);
    if (cleanMsg.toLowerCase().indexOf('[vite]') !== -1) return;
    var now = new Date().toISOString();
    var entry = {
      id: 'boot-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      timestamp: now,
      lastSeenAt: now,
      count: 1,
      severity: 'fatal',
      category: 'crash',
      source: source,
      message: cleanMsg,
      stack: stack ? redactBoot(stack, 2000) : undefined,
      route: redactBoot(window.location.pathname, 180)
    };
    window.__VERLUNE_BOOT_ERRORS__.push(entry);
    if (window.__VERLUNE_BOOT_ERRORS__.length > 30) {
      window.__VERLUNE_BOOT_ERRORS__.shift();
    }
    persistBootEntry(entry);
  }

  window.addEventListener(
    'error',
    function (ev) {
      if (window.__VERLUNE_APP_MOUNTED__) return;
      if (ev && ev.message) {
        recordBootError(
          'boot.onerror',
          ev.message,
          ev.error && ev.error.stack ? ev.error.stack : (ev.filename ? ev.filename + ':' + ev.lineno : '')
        );
      } else if (ev && ev.target && ev.target.tagName) {
        var tag = String(ev.target.tagName).toLowerCase();
        if (tag === 'script' || tag === 'link') {
          recordBootError('boot.' + tag, 'Failed to load ' + tag + ' asset', ev.target.src || ev.target.href || '');
        }
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', function (ev) {
    if (window.__VERLUNE_APP_MOUNTED__) return;
    var reason = ev && ev.reason;
    var msg = reason && reason.message ? reason.message : String(reason || 'Unhandled boot promise rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    recordBootError('boot.unhandledrejection', msg, stack);
  });

  function renderBootRescueOverlay() {
    if (window.__VERLUNE_APP_MOUNTED__) return;
    var isOAuthPopup = Boolean(window.opener && (window.location.search.indexOf('code=') !== -1 || window.location.hash.indexOf('access_token=') !== -1));
    if (isOAuthPopup) return;
    var root = document.getElementById('root') || document.body;
    if (!root || (root.childElementCount > 0 && document.getElementById('verlune-boot-rescue'))) return;
    if (root.childElementCount > 0 && window.__VERLUNE_BOOT_ERRORS__.length === 0) return;

    var container = document.createElement('div');
    container.id = 'verlune-boot-rescue';
    container.style.cssText = 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#070709;color:#ffffff;font-family:system-ui,-apple-system,sans-serif;';

    var card = document.createElement('div');
    card.style.cssText = 'max-width:640px;width:100%;border-radius:20px;border:1px solid rgba(255,255,255,0.16);background:rgba(20,22,28,0.94);padding:24px;box-sizing:border-box;';

    var title = document.createElement('h1');
    title.textContent = window.__VERLUNE_BOOT_ERRORS__.length > 0 ? 'Verlune failed to start' : 'Verlune did not finish booting';
    title.style.cssText = 'margin:0 0 8px 0;font-size:20px;font-weight:700;';
    card.appendChild(title);

    var desc = document.createElement('p');
    desc.textContent = 'A startup or module-loading problem prevented the main interface from rendering. Captured diagnostics are ready below without needing Settings access.';
    desc.style.cssText = 'margin:0 0 16px 0;font-size:13px;line-height:1.5;color:#9CA3AF;';
    card.appendChild(desc);

    var pre = document.createElement('pre');
    pre.style.cssText = 'margin:0 0 16px 0;max-height:220px;overflow:auto;padding:12px;border-radius:12px;background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.1);font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;line-height:1.45;color:#E5E7EB;white-space:pre-wrap;word-break:break-word;';
    var errs = window.__VERLUNE_BOOT_ERRORS__ || [];
    pre.textContent = errs.length > 0
      ? errs.map(function (e) { return '[' + e.timestamp + '] (' + e.source + ') ' + e.message + (e.stack ? '\n' + e.stack : ''); }).join('\n\n')
      : 'No JS exception was thrown before timeout, but #root remained unmounted at ' + window.location.pathname + '.';
    card.appendChild(pre);

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;';

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy Boot Report';
    copyBtn.style.cssText = 'height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    copyBtn.onclick = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pre.textContent || '').then(function () {
          copyBtn.textContent = 'Copied Report';
        }).catch(function () {});
      }
    };
    row.appendChild(copyBtn);

    var diagLink = document.createElement('a');
    diagLink.href = '/diagnostics';
    diagLink.textContent = 'Open /diagnostics';
    diagLink.style.cssText = 'display:inline-flex;align-items:center;height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;text-decoration:none;';
    row.appendChild(diagLink);

    var reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.textContent = 'Reload Verlune';
    reloadBtn.style.cssText = 'height:38px;padding:0 18px;border-radius:999px;border:none;background:#ffffff;color:#070709;font-size:12px;font-weight:700;cursor:pointer;';
    reloadBtn.onclick = function () { window.location.reload(); };
    row.appendChild(reloadBtn);

    card.appendChild(row);
    container.appendChild(card);
    root.appendChild(container);
  }

  window.setTimeout(function () {
    if (!window.__VERLUNE_APP_MOUNTED__ && window.__VERLUNE_BOOT_ERRORS__.length > 0) {
      renderBootRescueOverlay();
    }
  }, 1200);

  window.setTimeout(function () {
    if (!window.__VERLUNE_APP_MOUNTED__) {
      renderBootRescueOverlay();
    }
  }, 6500);
})();
