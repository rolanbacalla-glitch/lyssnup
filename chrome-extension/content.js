const BRIDGE_SOURCE = 'verlune-audio-bridge';
const PAGE_SOURCE = 'verlune-player-page';

let port = null;
let reconnectTimer = null;

function postToPage(payload) {
  window.postMessage({ source: BRIDGE_SOURCE, ...payload }, window.location.origin);
}

function connectBridge() {
  if (port) return;
  try {
    const nextPort = chrome.runtime.connect({ name: 'verlune-bridge' });
    port = nextPort;

    nextPort.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      postToPage(msg);
    });

    nextPort.onDisconnect.addListener(() => {
      if (port === nextPort) {
        port = null;
      }
      postToPage({ type: 'status', installed: true, active: false });
      if (reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connectBridge();
        }, 1200);
      }
    });
  } catch {
    port = null;
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || typeof event.data !== 'object') return;
  if (event.data.source !== PAGE_SOURCE) return;

  if (!port) {
    connectBridge();
  }

  if (event.data.type === 'hello') {
    postToPage({ type: 'hello-ack', installed: true });
    return;
  }

  if ((event.data.type === 'stop' || event.data.type === 'try-start') && port) {
    try {
      port.postMessage({ type: event.data.type });
    } catch {
      port = null;
      connectBridge();
    }
  }
});

connectBridge();
postToPage({ type: 'hello-ack', installed: true });
