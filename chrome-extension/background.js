const OFFSCREEN_PATH = 'offscreen.html';

let activeTabId = null;
let offscreenPort = null;
let creatingOffscreen = null;
const tabPorts = new Map();
const pendingOffscreenMessages = [];

function broadcastTabStatus(tabId, active) {
  const ports = tabPorts.get(tabId);
  if (!ports) return;
  for (const p of ports) {
    try {
      p.postMessage({ type: 'status', installed: true, active });
    } catch {
      // Ignore closed port
    }
  }
}

async function ensureOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl],
  });

  if (existingContexts.length > 0) {
    return;
  }

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  creatingOffscreen = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification: 'Real-time stereo VU and FFT analysis for Verlune without tab-sharing UI.',
  });

  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function sendToOffscreen(payload) {
  await ensureOffscreenDocument();
  if (offscreenPort) {
    offscreenPort.postMessage(payload);
  } else {
    pendingOffscreenMessages.push(payload);
  }
}

function stopActiveCapture() {
  const prevTabId = activeTabId;
  activeTabId = null;
  if (offscreenPort) {
    try {
      offscreenPort.postMessage({ type: 'stop' });
    } catch {
      // Ignore
    }
  }
  if (prevTabId !== null) {
    broadcastTabStatus(prevTabId, false);
    void chrome.action.setBadgeText({ tabId: prevTabId, text: '' }).catch(() => undefined);
  }
}

function startCaptureWithStreamId(tabId, streamId) {
  const prevTabId = activeTabId;
  activeTabId = tabId;
  if (prevTabId !== null && prevTabId !== tabId) {
    broadcastTabStatus(prevTabId, false);
    void chrome.action.setBadgeText({ tabId: prevTabId, text: '' }).catch(() => undefined);
  }

  broadcastTabStatus(tabId, true);
  void chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' }).catch(() => undefined);
  void chrome.action.setBadgeText({ tabId, text: 'VU' }).catch(() => undefined);
  void sendToOffscreen({ type: 'start', streamId, tabId });
}

// Direct 1-click extension icon or Alt+Shift+V gesture handler
chrome.action.onClicked.addListener((tab) => {
  if (!tab || typeof tab.id !== 'number') return;
  const tabId = tab.id;

  if (activeTabId === tabId) {
    stopActiveCapture();
    return;
  }

  // Must invoke tabCapture.getMediaStreamId synchronously inside the user gesture before awaiting
  chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
    const err = chrome.runtime.lastError;
    if (err || !streamId) {
      const ports = tabPorts.get(tabId);
      if (ports) {
        for (const p of ports) {
          try {
            p.postMessage({
              type: 'error',
              message: err?.message || 'Unable to obtain tab audio capture stream.',
            });
          } catch {
            // Ignore
          }
        }
      }
      return;
    }

    startCaptureWithStreamId(tabId, streamId);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabPorts.delete(tabId);
  if (activeTabId === tabId) {
    stopActiveCapture();
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'verlune-offscreen') {
    offscreenPort = port;
    while (pendingOffscreenMessages.length > 0) {
      const nextMsg = pendingOffscreenMessages.shift();
      try {
        port.postMessage(nextMsg);
      } catch {
        break;
      }
    }

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'audio-frame' && activeTabId !== null) {
        const ports = tabPorts.get(activeTabId);
        if (!ports) return;
        for (const p of ports) {
          try {
            p.postMessage(msg);
          } catch {
            // Ignore closed port
          }
        }
      } else if (msg.type === 'stopped') {
        const prev = activeTabId;
        activeTabId = null;
        if (prev !== null) {
          broadcastTabStatus(prev, false);
          void chrome.action.setBadgeText({ tabId: prev, text: '' }).catch(() => undefined);
        }
      } else if (msg.type === 'error' && activeTabId !== null) {
        const ports = tabPorts.get(activeTabId);
        if (ports) {
          for (const p of ports) {
            try {
              p.postMessage(msg);
            } catch {
              // Ignore
            }
          }
        }
        stopActiveCapture();
      }
    });

    port.onDisconnect.addListener(() => {
      if (offscreenPort === port) {
        offscreenPort = null;
      }
    });
    return;
  }

  if (port.name === 'verlune-bridge') {
    const tabId = port.sender?.tab?.id;
    if (typeof tabId !== 'number') {
      port.disconnect();
      return;
    }

    let set = tabPorts.get(tabId);
    if (!set) {
      set = new Set();
      tabPorts.set(tabId, set);
    }
    set.add(port);

    try {
      port.postMessage({
        type: 'status',
        installed: true,
        active: activeTabId === tabId,
      });
    } catch {
      // Ignore
    }

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'stop') {
        if (activeTabId === tabId) {
          stopActiveCapture();
        } else {
          broadcastTabStatus(tabId, false);
        }
      } else if (msg.type === 'try-start') {
        if (activeTabId === tabId) {
          broadcastTabStatus(tabId, true);
          return;
        }
        try {
          chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
            const err = chrome.runtime.lastError;
            if (err || !streamId) {
              try {
                port.postMessage({
                  type: 'needs-gesture',
                  message:
                    err?.message ||
                    'Press Alt+Shift+V (or click Verlune Live Audio Bridge in ⋮ → Extensions) to enable silent Live VU.',
                });
              } catch {
                // Ignore
              }
              return;
            }
            startCaptureWithStreamId(tabId, streamId);
          });
        } catch {
          try {
            port.postMessage({
              type: 'needs-gesture',
              message:
                'Press Alt+Shift+V (or click Verlune Live Audio Bridge in ⋮ → Extensions) to enable silent Live VU.',
            });
          } catch {
            // Ignore
          }
        }
      }
    });

    port.onDisconnect.addListener(() => {
      const tabSet = tabPorts.get(tabId);
      if (tabSet) {
        tabSet.delete(port);
        if (tabSet.size === 0) {
          tabPorts.delete(tabId);
        }
      }
    });
  }
});
