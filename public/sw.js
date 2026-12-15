const SHELL_CACHE = 'verlune-shell-v5';
const SW_CACHE_EPOCH = 'v5-mobile-audio-recovery';
const RELEASE_CACHE_PREFIX = 'verlune-rel-';
const DB_NAME = 'verlune-recovery-db';
const DB_STORE = 'kv';
const STATE_KEY = 'release-state';
const MANIFEST_PATH = '/release-manifest.json';

function createDefaultState() {
  return {
    lkg: null,
    candidate: null,
    quarantinedReleaseIds: [],
    activeFallbackReleaseId: null,
    lastRevertInfo: null,
  };
}

let stateQueue = Promise.resolve();

function openRecoveryDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readState() {
  try {
    const db = await openRecoveryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(STATE_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val && typeof val === 'object') {
          resolve({
            ...createDefaultState(),
            ...val,
            quarantinedReleaseIds: Array.isArray(val.quarantinedReleaseIds)
              ? val.quarantinedReleaseIds
              : [],
          });
        } else {
          resolve(createDefaultState());
        }
      };
      req.onerror = () => resolve(createDefaultState());
      tx.oncomplete = () => db.close();
    });
  } catch {
    return createDefaultState();
  }
}

async function writeState(nextState) {
  try {
    const db = await openRecoveryDb();
    await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(nextState, STATE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore IndexedDB quota/private mode errors
  }
}

function updateState(mutator) {
  const run = stateQueue.then(async () => {
    const current = await readState();
    const updated = await mutator(current);
    if (updated) {
      await writeState(updated);
      return updated;
    }
    return current;
  });
  stateQueue = run.catch(() => undefined);
  return run;
}

async function pruneReleaseCaches(state) {
  const keep = new Set([SHELL_CACHE]);
  if (state?.lkg?.cacheName) keep.add(state.lkg.cacheName);
  if (state?.candidate?.cacheName) keep.add(state.candidate.cacheName);
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => !keep.has(k) && (k.startsWith(RELEASE_CACHE_PREFIX) || k.startsWith('verlune-shell-')))
        .map((k) => caches.delete(k))
    );
  } catch {
    // Ignore cache cleanup errors
  }
}

async function fetchManifestWithTimeout(timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(MANIFEST_PATH, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    const data = await res.json();
    if (!data || typeof data.releaseId !== 'string' || !Array.isArray(data.assets)) {
      return null;
    }
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function warmReleaseCache(cacheName, assets) {
  try {
    const cache = await caches.open(cacheName);
    const uniqueAssets = Array.from(
      new Set(
        assets.filter(
          (item) =>
            typeof item === 'string' &&
            item.startsWith('/') &&
            !item.startsWith('/api/')
        )
      )
    );
    await Promise.all(
      uniqueAssets.map(async (assetPath) => {
        try {
          const existing = await cache.match(assetPath);
          if (existing) return;
          const res = await fetch(
            new Request(assetPath, {
              cache: assetPath === '/' || assetPath === '/boot-recovery.js' ? 'no-cache' : 'default',
            })
          );
          if (res.ok) {
            await cache.put(assetPath, res);
          }
        } catch {
          // Ignore individual non-critical asset prefetch failures
        }
      })
    );
  } catch {
    // Ignore cache errors
  }
}

async function serveFromReleaseCache(releaseSlot, pathname) {
  if (!releaseSlot?.cacheName) return null;
  try {
    const cache = await caches.open(releaseSlot.cacheName);
    const direct = await cache.match(pathname);
    if (direct) return direct;
    if (pathname !== '/' && !pathname.startsWith('/assets/')) {
      return await cache.match('/');
    }
  } catch {
    // Ignore cache read error
  }
  return null;
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const state = await readState();
      if (state.swCacheEpoch !== SW_CACHE_EPOCH) {
        try {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter(
                (k) =>
                  k !== SHELL_CACHE &&
                  (k.startsWith(RELEASE_CACHE_PREFIX) || k.startsWith('verlune-shell-'))
              )
              .map((k) => caches.delete(k))
          );
        } catch {
          // Ignore cache cleanup errors
        }
        await writeState({
          ...createDefaultState(),
          swCacheEpoch: SW_CACHE_EPOCH,
        });
      } else {
        await pruneReleaseCaches(state);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;
  const port = event.ports && event.ports[0];

  const reply = (payload) => {
    if (port) {
      port.postMessage(payload);
    }
  };

  if (data.type === 'VERLUNE_HEALTH_BEACON') {
    const releaseId = typeof data.releaseId === 'string' ? data.releaseId.trim() : '';
    if (!releaseId) {
      reply({ ok: false });
      return;
    }

    event.waitUntil(
      (async () => {
        let promotedSlot = null;
        let revertSnapshot = null;
        const nextState = await updateState(async (state) => {
          const existingSlot =
            state.candidate?.releaseId === releaseId
              ? state.candidate
              : state.lkg?.releaseId === releaseId
                ? state.lkg
                : null;

          const cacheName = existingSlot?.cacheName || `${RELEASE_CACHE_PREFIX}${releaseId}`;
          let assets = existingSlot?.assets || [];
          if (assets.length === 0) {
            const manifest = await fetchManifestWithTimeout(2500);
            if (manifest && manifest.releaseId === releaseId) {
              assets = manifest.assets;
            }
          }

          promotedSlot = {
            releaseId,
            cacheName,
            assets,
            promotedAt: new Date().toISOString(),
          };
          revertSnapshot =
            state.activeFallbackReleaseId === releaseId ? state.lastRevertInfo : null;

          return {
            ...state,
            lkg: promotedSlot,
            candidate: state.candidate?.releaseId === releaseId ? null : state.candidate,
            activeFallbackReleaseId: null,
            quarantinedReleaseIds: state.quarantinedReleaseIds.filter((id) => id !== releaseId),
            lastRevertInfo: revertSnapshot ? null : state.lastRevertInfo,
          };
        });

        if (promotedSlot?.assets?.length) {
          await warmReleaseCache(promotedSlot.cacheName, promotedSlot.assets);
        }
        await pruneReleaseCaches(nextState);
        reply({
          ok: true,
          lkgReleaseId: releaseId,
          revertInfo: revertSnapshot,
        });
      })()
    );
    return;
  }

  if (data.type === 'VERLUNE_ACTIVATE_ROLLBACK') {
    const badReleaseId = typeof data.badReleaseId === 'string' ? data.badReleaseId.trim() : '';
    const reason = typeof data.reason === 'string' ? data.reason.slice(0, 240) : 'Startup crash';

    event.waitUntil(
      (async () => {
        let result = { reverted: false };
        const nextState = await updateState(async (state) => {
          const lkg = state.lkg;
          if (!lkg || !lkg.releaseId || lkg.releaseId === badReleaseId) {
            return state;
          }

          try {
            const lkgCache = await caches.open(lkg.cacheName);
            const htmlMatch = await lkgCache.match('/');
            const keys = await lkgCache.keys();
            const hasBundleAsset = keys.some((req) => new URL(req.url).pathname.startsWith('/assets/'));
            if (!htmlMatch || !hasBundleAsset) {
              return state;
            }
          } catch {
            return state;
          }

          const quarantined = badReleaseId
            ? [badReleaseId, ...state.quarantinedReleaseIds.filter((id) => id !== badReleaseId)].slice(0, 12)
            : state.quarantinedReleaseIds;

          result = {
            reverted: true,
            fromReleaseId: badReleaseId || 'unknown',
            toReleaseId: lkg.releaseId,
          };

          return {
            ...state,
            candidate: state.candidate?.releaseId === badReleaseId ? null : state.candidate,
            quarantinedReleaseIds: quarantined,
            activeFallbackReleaseId: lkg.releaseId,
            lastRevertInfo: {
              fromReleaseId: badReleaseId || 'unknown',
              toReleaseId: lkg.releaseId,
              reason,
              at: new Date().toISOString(),
            },
          };
        });

        await pruneReleaseCaches(nextState);
        reply(result);
      })()
    );
    return;
  }

  if (data.type === 'VERLUNE_GET_RECOVERY_STATUS') {
    event.waitUntil(
      readState().then((state) => {
        reply({
          lkgReleaseId: state.lkg?.releaseId || null,
          candidateReleaseId: state.candidate?.releaseId || null,
          activeFallbackReleaseId: state.activeFallbackReleaseId || null,
          quarantinedReleaseIds: state.quarantinedReleaseIds || [],
          lastRevertInfo: state.lastRevertInfo || null,
        });
      })
    );
    return;
  }

  if (data.type === 'VERLUNE_PURGE_CACHES') {
    event.waitUntil(
      (async () => {
        try {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((k) => k.startsWith(RELEASE_CACHE_PREFIX) || k.startsWith('verlune-shell-'))
              .map((k) => caches.delete(k))
          );
        } catch {
          // Ignore cache purge errors
        }
        await writeState({
          ...createDefaultState(),
          swCacheEpoch: SW_CACHE_EPOCH,
        });
        reply({ ok: true });
      })()
    );
  }
});

async function handleNavigate(request, event) {
  const url = new URL(request.url);
  const state = await readState();
  const manifest = await fetchManifestWithTimeout(3500);

  // If the server is serving a quarantined broken release and we have a healthy LKG slot, silently serve LKG
  if (
    manifest &&
    state.quarantinedReleaseIds.includes(manifest.releaseId) &&
    state.lkg &&
    state.lkg.releaseId !== manifest.releaseId
  ) {
    const lkgHtml = await serveFromReleaseCache(state.lkg, '/');
    if (lkgHtml) {
      event.waitUntil(
        updateState((curr) => ({
          ...curr,
          activeFallbackReleaseId: curr.lkg ? curr.lkg.releaseId : null,
        }))
      );
      return lkgHtml;
    }
  }

  // If we were reverted to LKG and manifest is temporarily unreachable (offline), stay on LKG cleanly
  if (!manifest && state.activeFallbackReleaseId && state.lkg) {
    const lkgHtml = await serveFromReleaseCache(state.lkg, '/');
    if (lkgHtml) return lkgHtml;
  }

  try {
    const response = await fetch(new Request(request.url, { cache: 'no-cache' }));
    if (response.ok) {
      if (manifest && manifest.releaseId) {
        const cacheName = `${RELEASE_CACHE_PREFIX}${manifest.releaseId}`;
        const copy = response.clone();
        event.waitUntil(
          (async () => {
            try {
              const cache = await caches.open(cacheName);
              await cache.put('/', copy);
              if (url.pathname !== '/') {
                await cache.put(url.pathname, response.clone());
              }
            } catch {
              // Ignore cache put errors
            }

            const updated = await updateState((curr) => {
              const isNewRelease =
                !curr.quarantinedReleaseIds.includes(manifest.releaseId) &&
                curr.activeFallbackReleaseId !== manifest.releaseId;
              return {
                ...curr,
                candidate: {
                  releaseId: manifest.releaseId,
                  cacheName,
                  assets: manifest.assets,
                },
                activeFallbackReleaseId: isNewRelease ? null : curr.activeFallbackReleaseId,
              };
            });

            await warmReleaseCache(cacheName, manifest.assets);
            await pruneReleaseCaches(updated);
          })()
        );
      } else {
        const copy = response.clone();
        event.waitUntil(
          caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => undefined)
        );
      }
      return response;
    }

    // Upstream returned 5xx/4xx for index.html: fall back to LKG if available
    if (state.lkg) {
      const lkgHtml = await serveFromReleaseCache(state.lkg, '/');
      if (lkgHtml) return lkgHtml;
    }
    return response;
  } catch {
    if (state.lkg) {
      const lkgHtml = await serveFromReleaseCache(state.lkg, '/');
      if (lkgHtml) return lkgHtml;
    }
    if (state.candidate) {
      const candidateHtml = await serveFromReleaseCache(state.candidate, '/');
      if (candidateHtml) return candidateHtml;
    }
    const shell = await caches.open(SHELL_CACHE).then((c) => c.match('/')).catch(() => null);
    if (shell) return shell;
    return new Response('Verlune is temporarily unavailable offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleHashedAsset(request, event) {
  const url = new URL(request.url);
  const state = await readState();

  // When reverted to LKG, prefer LKG cache first so older chunk filenames never 404 on the server
  if (state.activeFallbackReleaseId && state.lkg) {
    const lkgMatch = await serveFromReleaseCache(state.lkg, url.pathname);
    if (lkgMatch) return lkgMatch;
  }

  if (state.candidate) {
    const candidateMatch = await serveFromReleaseCache(state.candidate, url.pathname);
    if (candidateMatch) return candidateMatch;
  }

  if (state.lkg) {
    const lkgMatch = await serveFromReleaseCache(state.lkg, url.pathname);
    if (lkgMatch) return lkgMatch;
  }

  try {
    const response = await fetch(request);
    if (response.ok && state.candidate?.cacheName) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(state.candidate.cacheName)
          .then((cache) => cache.put(url.pathname, copy))
          .catch(() => undefined)
      );
    }
    return response;
  } catch {
    return new Response('Asset unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleBootCriticalFile(request, event) {
  const url = new URL(request.url);
  const state = await readState();

  if (state.activeFallbackReleaseId && state.lkg) {
    const lkgMatch = await serveFromReleaseCache(state.lkg, url.pathname);
    if (lkgMatch) return lkgMatch;
  }

  try {
    const response = await fetch(new Request(request.url, { cache: 'no-cache' }));
    if (response.ok) {
      const copy = response.clone();
      const targetCache = state.candidate?.cacheName || SHELL_CACHE;
      event.waitUntil(
        caches.open(targetCache).then((cache) => cache.put(url.pathname, copy)).catch(() => undefined)
      );
    }
    return response;
  } catch {
    if (state.lkg) {
      const lkgMatch = await serveFromReleaseCache(state.lkg, url.pathname);
      if (lkgMatch) return lkgMatch;
    }
    const shellMatch = await caches.open(SHELL_CACHE).then((c) => c.match(url.pathname)).catch(() => null);
    if (shellMatch) return shellMatch;
    return new Response('Asset unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname === MANIFEST_PATH ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request, event));
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleHashedAsset(request, event));
    return;
  }

  if (url.pathname === '/boot-recovery.js' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(handleBootCriticalFile(request, event));
    return;
  }

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(
            caches.open(SHELL_CACHE).then((c) => c.put(request, copy)).catch(() => undefined)
          );
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        return new Response('Resource unavailable offline.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
  );
});
