let port = null;
let audioCtx = null;
let mediaStream = null;
let sourceNode = null;
let splitterNode = null;
let leftAnalyser = null;
let rightAnalyser = null;
let monoAnalyser = null;
let frameTimer = null;

let timeBufL = null;
let timeBufR = null;
let freqBuf = null;
let waveBuf = null;

function connectPort() {
  port = chrome.runtime.connect({ name: 'verlune-offscreen' });
  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'start' && msg.streamId) {
      void startCapture(msg.streamId);
    } else if (msg.type === 'stop') {
      stopCapture(true);
    }
  });
  port.onDisconnect.addListener(() => {
    port = null;
    setTimeout(connectPort, 250);
  });
}

connectPort();

function stopCapture(notify = true) {
  if (frameTimer !== null) {
    clearInterval(frameTimer);
    frameTimer = null;
  }

  if (sourceNode) {
    try {
      sourceNode.disconnect();
    } catch {
      // Ignore
    }
    sourceNode = null;
  }

  if (splitterNode) {
    try {
      splitterNode.disconnect();
    } catch {
      // Ignore
    }
    splitterNode = null;
  }

  leftAnalyser = null;
  rightAnalyser = null;
  monoAnalyser = null;

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore
      }
    });
    mediaStream = null;
  }

  if (notify && port) {
    try {
      port.postMessage({ type: 'stopped' });
    } catch {
      // Ignore
    }
  }
}

async function startCapture(streamId) {
  stopCapture(false);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    });

    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) {
      stream.getTracks().forEach((t) => t.stop());
      port?.postMessage({ type: 'error', message: 'No audio track found on tab.' });
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    mediaStream = stream;
    sourceNode = audioCtx.createMediaStreamSource(stream);
    // Pass original tab audio cleanly back to output speakers so Chrome tabCapture does not mute playback
    sourceNode.connect(audioCtx.destination);

    splitterNode = audioCtx.createChannelSplitter(2);
    sourceNode.connect(splitterNode);

    leftAnalyser = audioCtx.createAnalyser();
    leftAnalyser.fftSize = 2048;
    leftAnalyser.smoothingTimeConstant = 0.28;

    rightAnalyser = audioCtx.createAnalyser();
    rightAnalyser.fftSize = 2048;
    rightAnalyser.smoothingTimeConstant = 0.28;

    monoAnalyser = audioCtx.createAnalyser();
    monoAnalyser.fftSize = 256;
    monoAnalyser.smoothingTimeConstant = 0.34;

    splitterNode.connect(leftAnalyser, 0);
    splitterNode.connect(rightAnalyser, 1);
    sourceNode.connect(monoAnalyser);

    timeBufL = new Float32Array(leftAnalyser.fftSize);
    timeBufR = new Float32Array(rightAnalyser.fftSize);
    freqBuf = new Uint8Array(monoAnalyser.frequencyBinCount);
    waveBuf = new Uint8Array(monoAnalyser.frequencyBinCount);

    audioTrack.addEventListener(
      'ended',
      () => {
        stopCapture(true);
      },
      { once: true }
    );

    port?.postMessage({ type: 'started' });

    const sampleRate = audioCtx.sampleRate || 48000;
    frameTimer = setInterval(() => {
      if (!leftAnalyser || !rightAnalyser || !monoAnalyser || !port) return;

      leftAnalyser.getFloatTimeDomainData(timeBufL);
      rightAnalyser.getFloatTimeDomainData(timeBufR);
      monoAnalyser.getByteFrequencyData(freqBuf);
      monoAnalyser.getByteTimeDomainData(waveBuf);

      let sumSqL = 0;
      let sumSqR = 0;
      let peakL = 0;
      let peakR = 0;
      const len = timeBufL.length;

      for (let i = 0; i < len; i++) {
        const sl = timeBufL[i];
        const sr = timeBufR[i];
        sumSqL += sl * sl;
        sumSqR += sr * sr;
        const al = sl < 0 ? -sl : sl;
        const ar = sr < 0 ? -sr : sr;
        if (al > peakL) peakL = al;
        if (ar > peakR) peakR = ar;
      }

      const rmsL = Math.sqrt(sumSqL / len);
      const rmsR = Math.sqrt(sumSqR / len);
      const peakDbfsL = peakL > 1e-7 ? 20 * Math.log10(peakL) : -144;
      const peakDbfsR = peakR > 1e-7 ? 20 * Math.log10(peakR) : -144;

      try {
        port.postMessage({
          type: 'audio-frame',
          rmsL,
          rmsR,
          peakDbfsL,
          peakDbfsR,
          sampleRate,
          freq: Array.from(freqBuf),
          wave: Array.from(waveBuf),
        });
      } catch {
        // Ignore transient disconnect while worker restarts
      }
    }, 16);
  } catch (err) {
    port?.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Unable to start silent tab audio capture',
    });
  }
}
