(function () {
  var LOG_STORAGE_KEY = 'verlune_debug_logs_v1';
  var GUARD_STORAGE_KEY = 'verlune_boot_guard_v1';
  var SESSION_RELOAD_CAP_KEY = 'verlune_boot_reload_cap_v1';
  var GUARD_WINDOW_MS = 45000;
  var MAX_SESSION_RELOADS = 3;
  var SW_TIMEOUT_MS = 1200;
  var MANIFEST_TIMEOUT_MS = 2000;

  window.__VERLUNE_APP_MOUNTED__ = false;
  window.__VERLUNE_BOOT_ERRORS__ = [];

  var stabilityConfirmed = false;
  var failureHandlingInProgress = false;

  function getReleaseId() {
    try {
      var meta = document.querySelector('meta[name="verlune-release"]');
      var val = meta && meta.getAttribute('content');
      return val ? String(val).trim() : '';
    } catch (_) {
      return '';
    }
  }

  function isExcludedRoute() {
    try {
      var isOAuthPopup = Boolean(
        window.opener &&
          (window.location.search.indexOf('code=') !== -1 ||
            window.location.hash.indexOf('access_token=') !== -1)
      );
      if (isOAuthPopup) return true;
      var p = window.location.pathname || '';
      if (p === '/diagnostics' || p === '/diagnostics/') return true;
      if (window.location.hash === '#diagnostics') return true;
    } catch (_) {}
    return false;
  }

  function redactBoot(str, maxLen) {
    if (!str) return '';
    var out = String(str)
      .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
      .replace(
        /([?&](?:access_token|refresh_token|token|code|state|client_secret|secret|password|auth|api_key|apikey)=)[^&\s#]+/gi,
        '$1[redacted]'
      )
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
    if (maxLen && out.length > maxLen) {
      out = out.slice(0, maxLen) + '... [truncated]';
    }
    return out;
  }

  function sendBeaconDiagnostic(entry) {
    try {
      var releaseId = getReleaseId();
      var body = JSON.stringify({
        severity: entry.severity,
        category: entry.category,
        source: entry.source,
        message: entry.message,
        stack: entry.stack,
        route: entry.route,
        timestamp: entry.timestamp,
        userAgent: navigator.userAgent,
        context: releaseId ? { releaseId: releaseId } : undefined,
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(
          '/api/diagnostics/report',
          new Blob([body], { type: 'text/plain;charset=UTF-8' })
        );
      } else if (window.fetch) {
        window
          .fetch('/api/diagnostics/report', {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: body,
            keepalive: true,
          })
          .catch(function () {});
      }
    } catch (_) {}
  }

  function persistBootEntry(entry) {
    try {
      var raw = window.localStorage.getItem(LOG_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) parsed = [];
      parsed.unshift(entry);
      if (parsed.length > 300) parsed.length = 300;
      window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(parsed));
    } catch (_) {
      // Ignore localStorage failures during boot recovery
    }
    sendBeaconDiagnostic(entry);
  }

  function recordBootError(source, message, stack, severity) {
    var cleanMsg = redactBoot(message || 'Pre-boot failure', 600);
    if (cleanMsg.toLowerCase().indexOf('[vite]') !== -1) return;
    var now = new Date().toISOString();
    var entry = {
      id: 'boot-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      timestamp: now,
      lastSeenAt: now,
      count: 1,
      severity: severity || 'fatal',
      category: 'crash',
      source: source,
      message: cleanMsg,
      stack: stack ? redactBoot(stack, 2000) : undefined,
      route: redactBoot(window.location.pathname, 180),
    };
    window.__VERLUNE_BOOT_ERRORS__.push(entry);
    if (window.__VERLUNE_BOOT_ERRORS__.length > 30) {
      window.__VERLUNE_BOOT_ERRORS__.shift();
    }
    persistBootEntry(entry);
  }

  function readGuard() {
    try {
      var raw = window.localStorage.getItem(GUARD_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    try {
      var sRaw = window.sessionStorage.getItem(GUARD_STORAGE_KEY);
      if (sRaw) {
        var sParsed = JSON.parse(sRaw);
        if (sParsed && typeof sParsed === 'object') return sParsed;
      }
    } catch (_) {}
    return null;
  }

  function writeGuard(guard) {
    var wrote = false;
    try {
      if (!guard) {
        window.localStorage.removeItem(GUARD_STORAGE_KEY);
      } else {
        window.localStorage.setItem(GUARD_STORAGE_KEY, JSON.stringify(guard));
      }
      wrote = true;
    } catch (_) {}
    try {
      if (!guard) {
        window.sessionStorage.removeItem(GUARD_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(GUARD_STORAGE_KEY, JSON.stringify(guard));
      }
      wrote = true;
    } catch (_) {}
    return wrote;
  }

  function canReloadSafely() {
    var now = Date.now();
    try {
      var raw = window.sessionStorage.getItem(SESSION_RELOAD_CAP_KEY);
      var timestamps = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(timestamps)) timestamps = [];
      timestamps = timestamps.filter(function (ts) {
        return typeof ts === 'number' && now - ts < GUARD_WINDOW_MS;
      });
      if (timestamps.length >= MAX_SESSION_RELOADS) {
        return false;
      }
      timestamps.push(now);
      window.sessionStorage.setItem(SESSION_RELOAD_CAP_KEY, JSON.stringify(timestamps));
      return true;
    } catch (_) {
      // If sessionStorage is unavailable, refuse automatic reload to prevent infinite loops
      return false;
    }
  }

  function clearReloadCap() {
    try {
      window.sessionStorage.removeItem(SESSION_RELOAD_CAP_KEY);
    } catch (_) {}
  }

  function safeReloadOrOverlay() {
    if (canReloadSafely()) {
      window.location.reload();
      return true;
    }
    renderBootRescueOverlay();
    return false;
  }

  function checkReleaseManifestDrift(currentReleaseId) {
    if (!currentReleaseId || !window.fetch) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var done = false;
      var timer = window.setTimeout(function () {
        if (!done) {
          done = true;
          resolve(false);
        }
      }, MANIFEST_TIMEOUT_MS);

      window
        .fetch('/release-manifest.json', { cache: 'no-store' })
        .then(function (res) {
          if (!res || !res.ok) return null;
          return res.json();
        })
        .then(function (data) {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          if (data && typeof data.releaseId === 'string' && data.releaseId.trim() && data.releaseId.trim() !== currentReleaseId) {
            resolve(data.releaseId.trim());
          } else {
            resolve(false);
          }
        })
        .catch(function () {
          if (!done) {
            done = true;
            window.clearTimeout(timer);
            resolve(false);
          }
        });
    });
  }

  function applySafeModeCleanup() {
    var removed = [];
    try {
      var keys = [];
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        if (k) keys.push(k);
      }
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        if (
          key.indexOf('lyssnup_') === 0 ||
          key === 'verlune:chunk_reload_at'
        ) {
          window.localStorage.removeItem(key);
          removed.push(key);
        }
      }
    } catch (_) {}
    try {
      window.sessionStorage.removeItem('verlune:chunk_reload_at');
    } catch (_) {}
    return removed;
  }

  function sendSwMessage(payload) {
    return new Promise(function (resolve) {
      if (!('serviceWorker' in navigator)) {
        resolve(null);
        return;
      }

      var settled = false;
      var timer = window.setTimeout(function () {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, SW_TIMEOUT_MS);

      function finish(val) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      }

      try {
        var target = navigator.serviceWorker.controller;
        if (target) {
          var ch = new MessageChannel();
          ch.port1.onmessage = function (ev) {
            finish(ev.data || null);
          };
          target.postMessage(payload, [ch.port2]);
          return;
        }

        navigator.serviceWorker.ready
          .then(function (reg) {
            var active = reg && reg.active;
            if (!active) {
              finish(null);
              return;
            }
            var ch2 = new MessageChannel();
            ch2.port1.onmessage = function (ev) {
              finish(ev.data || null);
            };
            active.postMessage(payload, [ch2.port2]);
          })
          .catch(function () {
            finish(null);
          });
      } catch (_) {
        finish(null);
      }
    });
  }

  function renderBootRescueOverlay() {
    if (stabilityConfirmed || isExcludedRoute()) return;
    var root = document.getElementById('root') || document.body;
    if (!root || document.getElementById('verlune-boot-rescue')) return;

    while (root.firstChild) {
      root.removeChild(root.firstChild);
    }

    var container = document.createElement('div');
    container.id = 'verlune-boot-rescue';
    container.setAttribute('role', 'alert');
    container.setAttribute('aria-live', 'assertive');
    container.setAttribute('tabindex', '-1');
    container.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#070709;color:#ffffff;font-family:system-ui,-apple-system,sans-serif;outline:none;';

    var focusStyle = document.createElement('style');
    focusStyle.textContent =
      '#verlune-boot-rescue button:focus-visible,#verlune-boot-rescue a:focus-visible{outline:2px solid rgba(255,255,255,0.85);outline-offset:2px;}';
    container.appendChild(focusStyle);

    var card = document.createElement('div');
    card.style.cssText =
      'max-width:640px;width:100%;border-radius:20px;border:1px solid rgba(255,255,255,0.16);background:rgba(20,22,28,0.94);padding:24px;box-sizing:border-box;';

    var title = document.createElement('h1');
    title.textContent =
      window.__VERLUNE_BOOT_ERRORS__.length > 0
        ? 'Verlune failed to start'
        : 'Verlune did not finish booting';
    title.style.cssText = 'margin:0 0 8px 0;font-size:20px;font-weight:700;';
    card.appendChild(title);

    var desc = document.createElement('p');
    desc.textContent =
      'Automatic recovery could not finish starting the player. Captured diagnostics are ready below without needing Settings access.';
    desc.style.cssText = 'margin:0 0 16px 0;font-size:13px;line-height:1.5;color:#9CA3AF;';
    card.appendChild(desc);

    var pre = document.createElement('pre');
    pre.style.cssText =
      'margin:0 0 16px 0;max-height:220px;overflow:auto;padding:12px;border-radius:12px;background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.1);font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;line-height:1.45;color:#E5E7EB;white-space:pre-wrap;word-break:break-word;';
    var errs = window.__VERLUNE_BOOT_ERRORS__ || [];
    pre.textContent =
      errs.length > 0
        ? errs
            .map(function (e) {
              return (
                '[' +
                e.timestamp +
                '] (' +
                e.source +
                ') ' +
                e.message +
                (e.stack ? '\n' + e.stack : '')
              );
            })
            .join('\n\n')
        : 'No JS exception was thrown before timeout, but #root remained unmounted at ' +
          window.location.pathname +
          '.';
    card.appendChild(pre);

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;';

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy Boot Report';
    copyBtn.style.cssText =
      'height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    copyBtn.onclick = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(pre.textContent || '')
          .then(function () {
            copyBtn.textContent = 'Copied Report';
          })
          .catch(function () {});
      }
    };
    row.appendChild(copyBtn);

    var safeBtn = document.createElement('button');
    safeBtn.type = 'button';
    safeBtn.textContent = 'Safe Mode Reset';
    safeBtn.style.cssText =
      'height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    safeBtn.onclick = function () {
      applySafeModeCleanup();
      writeGuard(null);
      clearReloadCap();
      window.location.reload();
    };
    row.appendChild(safeBtn);

    var resetCacheBtn = document.createElement('button');
    resetCacheBtn.type = 'button';
    resetCacheBtn.textContent = 'Reset Cache & Reload';
    resetCacheBtn.style.cssText =
      'height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    resetCacheBtn.onclick = function () {
      resetCacheBtn.disabled = true;
      resetCacheBtn.textContent = 'Clearing Cache…';
      writeGuard(null);
      clearReloadCap();
      var tasks = [];
      try {
        if ('caches' in window && window.caches && window.caches.keys) {
          tasks.push(
            window.caches
              .keys()
              .then(function (keys) {
                return Promise.all(
                  keys.map(function (k) {
                    return window.caches.delete(k);
                  })
                );
              })
              .catch(function () {})
          );
        }
      } catch (_) {}
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
          tasks.push(
            navigator.serviceWorker
              .getRegistrations()
              .then(function (regs) {
                return Promise.all(
                  regs.map(function (reg) {
                    return reg.unregister();
                  })
                );
              })
              .catch(function () {})
          );
        }
      } catch (_) {}
      Promise.all(tasks)
        .catch(function () {})
        .then(function () {
          window.location.reload();
        });
    };
    row.appendChild(resetCacheBtn);

    var diagLink = document.createElement('a');
    diagLink.href = '/diagnostics';
    diagLink.textContent = 'Open /diagnostics';
    diagLink.style.cssText =
      'display:inline-flex;align-items:center;height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:12px;font-weight:600;text-decoration:none;';
    row.appendChild(diagLink);

    var reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.textContent = 'Reload Verlune';
    reloadBtn.style.cssText =
      'height:38px;padding:0 18px;border-radius:999px;border:none;background:#ffffff;color:#070709;font-size:12px;font-weight:700;cursor:pointer;';
    reloadBtn.onclick = function () {
      writeGuard(null);
      clearReloadCap();
      window.location.reload();
    };
    row.appendChild(reloadBtn);

    card.appendChild(row);
    container.appendChild(card);
    root.appendChild(container);
    try {
      container.focus();
    } catch (_) {}
  }

  function triggerRecoveryPipeline(reason, source, message, stack) {
    if (stabilityConfirmed || failureHandlingInProgress || isExcludedRoute()) {
      return Promise.resolve(false);
    }
    failureHandlingInProgress = true;

    var releaseId = getReleaseId();
    if (!releaseId) {
      // Dev mode (no release manifest): render diagnostic overlay instead of silently looping
      renderBootRescueOverlay();
      return Promise.resolve(false);
    }

    var now = Date.now();
    var guard = readGuard();
    if (
      !guard ||
      guard.releaseId !== releaseId ||
      !guard.firstAttemptAt ||
      now - guard.firstAttemptAt > GUARD_WINDOW_MS
    ) {
      guard = {
        releaseId: releaseId,
        attempts: 0,
        firstAttemptAt: now,
        revertedFrom: guard && guard.releaseId === releaseId ? guard.revertedFrom : null,
        revertedAt: guard && guard.releaseId === releaseId ? guard.revertedAt : 0,
        safeModeTriedForRelease:
          guard && guard.safeModeTriedForRelease === releaseId ? releaseId : null,
      };
    }

    guard.attempts = (guard.attempts || 0) + 1;

    // Strike 1 for non-timeout errors: give one quick clean reload in case of transient hiccup or release-manifest drift
    if (guard.attempts === 1 && !guard.revertedFrom && reason !== 'mount_timeout') {
      if (!writeGuard(guard)) {
        renderBootRescueOverlay();
        return Promise.resolve(false);
      }
      if (reason === 'asset_error') {
        return checkReleaseManifestDrift(releaseId).then(function (latestReleaseId) {
          if (latestReleaseId) {
            recordBootError(
              'boot.drift',
              'Release manifest drift detected (' + releaseId + ' -> ' + latestReleaseId + '); reloading latest build',
              '',
              'warn'
            );
          }
          return safeReloadOrOverlay();
        });
      }
      return Promise.resolve(safeReloadOrOverlay());
    }

    // Strike 2+ (or mount timeout): attempt silent LKG rollback via Service Worker if not already reverted
    if (!guard.revertedFrom) {
      return sendSwMessage({
        type: 'VERLUNE_ACTIVATE_ROLLBACK',
        badReleaseId: releaseId,
        reason: reason + ': ' + redactBoot(message || '', 120),
      }).then(function (swRes) {
        if (swRes && swRes.reverted && swRes.toReleaseId) {
          recordBootError(
            'auto-rollback',
            'Silent rollback triggered from release ' +
              releaseId +
              ' to Last Known Good ' +
              swRes.toReleaseId +
              ' (' +
              source +
              ': ' +
              redactBoot(message || reason, 180) +
              ')',
            stack,
            'warn'
          );
          writeGuard({
            releaseId: swRes.toReleaseId,
            attempts: 0,
            firstAttemptAt: Date.now(),
            revertedFrom: releaseId,
            revertedAt: Date.now(),
            safeModeTriedForRelease: guard.safeModeTriedForRelease || null,
          });
          return safeReloadOrOverlay();
        }

        // No LKG available (e.g. first visit): fall back to Safe Mode state reset once before giving up
        if (guard.safeModeTriedForRelease !== releaseId) {
          var cleared = applySafeModeCleanup();
          if (cleared.length > 0) {
            recordBootError(
              'safe-mode',
              'Cleared persisted UI settings (' +
                cleared.length +
                ' keys) after startup crash on release ' +
                releaseId,
              stack,
              'warn'
            );
            guard.safeModeTriedForRelease = releaseId;
            writeGuard(guard);
            return safeReloadOrOverlay();
          }
        }

        writeGuard(guard);
        renderBootRescueOverlay();
        return false;
      });
    }

    // Already reverted to LKG, yet LKG still crashed: try Safe Mode cleanup once before halting
    if (guard.safeModeTriedForRelease !== releaseId) {
      var clearedAfterRevert = applySafeModeCleanup();
      guard.safeModeTriedForRelease = releaseId;
      writeGuard(guard);
      if (clearedAfterRevert.length > 0) {
        recordBootError(
          'safe-mode',
          'Cleared persisted UI settings (' +
            clearedAfterRevert.length +
            ' keys) after fallback boot crash on ' +
            releaseId,
          stack,
          'warn'
        );
        return Promise.resolve(safeReloadOrOverlay());
      }
    }

    // Hard stop: prevent infinite reload loop
    renderBootRescueOverlay();
    return Promise.resolve(false);
  }

  window.addEventListener(
    'error',
    function (ev) {
      if (stabilityConfirmed || window.__VERLUNE_APP_MOUNTED__) return;
      if (ev && ev.message) {
        var stack =
          ev.error && ev.error.stack
            ? ev.error.stack
            : ev.filename
              ? ev.filename + ':' + ev.lineno
              : '';
        recordBootError('boot.onerror', ev.message, stack, 'fatal');
        void triggerRecoveryPipeline('boot_error', 'boot.onerror', ev.message, stack);
      } else if (ev && ev.target && ev.target.tagName) {
        var tag = String(ev.target.tagName).toLowerCase();
        if (tag === 'script' || tag === 'link') {
          var assetSrc = ev.target.src || ev.target.href || '';
          var msg = 'Failed to load ' + tag + ' asset';

          // Ignore non-critical <link> tags (icons, manifest, preconnect, etc.)
          if (tag === 'link') {
            var rel = String(ev.target.rel || '').toLowerCase();
            if (rel !== 'stylesheet' && rel !== 'modulepreload') {
              recordBootError('boot.' + tag, msg, assetSrc, 'warn');
              return;
            }
          }

          // Cross-origin scripts/links (e.g. Cloudflare Insights, analytics, external SDKs)
          // must not block app startup or trigger fatal boot recovery.
          if (assetSrc) {
            try {
              var resolvedUrl = new URL(assetSrc, window.location.href);
              if (resolvedUrl.origin !== window.location.origin) {
                recordBootError('boot.' + tag, msg, assetSrc, 'warn');
                return;
              }
            } catch (_urlErr) {
              // If URL parsing fails, fall through to fatal handling
            }
          }

          recordBootError('boot.' + tag, msg, assetSrc, 'fatal');
          void triggerRecoveryPipeline('asset_error', 'boot.' + tag, msg, assetSrc);
        }
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', function (ev) {
    if (stabilityConfirmed || window.__VERLUNE_APP_MOUNTED__) return;
    var reason = ev && ev.reason;
    var msg =
      reason && reason.message
        ? reason.message
        : String(reason || 'Unhandled boot promise rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    recordBootError('boot.unhandledrejection', msg, stack, 'fatal');
    void triggerRecoveryPipeline('unhandled_rejection', 'boot.unhandledrejection', msg, stack);
  });

  window.__VERLUNE_RECOVERY__ = {
    getReleaseId: getReleaseId,
    isStabilityConfirmed: function () {
      return stabilityConfirmed;
    },
    reportEarlyCrash: function (source, message, stack) {
      if (stabilityConfirmed) return Promise.resolve(false);
      recordBootError(source || 'ErrorBoundary', message, stack, 'fatal');
      return triggerRecoveryPipeline('early_react_crash', source || 'ErrorBoundary', message, stack);
    },
    confirmHealthy: function () {
      if (stabilityConfirmed) return Promise.resolve(null);
      stabilityConfirmed = true;
      var releaseId = getReleaseId();
      var guard = readGuard();
      var revertNotice = null;
      if (guard && guard.revertedFrom) {
        revertNotice = {
          fromReleaseId: guard.revertedFrom,
          toReleaseId: releaseId || guard.releaseId,
        };
      }
      writeGuard(null);
      clearReloadCap();
      if (!releaseId) {
        return Promise.resolve(revertNotice);
      }
      return sendSwMessage({
        type: 'VERLUNE_HEALTH_BEACON',
        releaseId: releaseId,
      }).then(function (res) {
        if (!revertNotice && res && res.revertInfo) {
          return res.revertInfo;
        }
        return revertNotice;
      });
    },
    getSwRecoveryStatus: function () {
      return sendSwMessage({ type: 'VERLUNE_GET_RECOVERY_STATUS' });
    },
    applySafeModeReset: function () {
      applySafeModeCleanup();
      writeGuard(null);
      clearReloadCap();
      window.location.reload();
    },
  };

  window.setTimeout(function () {
    if (!stabilityConfirmed && !window.__VERLUNE_APP_MOUNTED__ && window.__VERLUNE_BOOT_ERRORS__.length > 0) {
      var first = window.__VERLUNE_BOOT_ERRORS__[0];
      void triggerRecoveryPipeline('boot_error', first.source, first.message, first.stack);
    }
  }, 1200);

  window.setTimeout(function () {
    if (!stabilityConfirmed && !window.__VERLUNE_APP_MOUNTED__) {
      recordBootError(
        'boot.timeout',
        'Verlune did not finish mounting within 6500ms at ' + window.location.pathname,
        '',
        'fatal'
      );
      void triggerRecoveryPipeline(
        'mount_timeout',
        'boot.timeout',
        'Root did not mount within 6500ms',
        ''
      );
    }
  }, 6500);
})();
