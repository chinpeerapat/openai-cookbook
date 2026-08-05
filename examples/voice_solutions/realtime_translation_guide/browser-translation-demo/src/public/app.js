import { buildAudioMixState } from "/audio-mix.js";
import {
  BLACKHOLE_DEVICE_LABEL,
  captureBlackHoleAudio,
} from "/audio-input.js";
import {
  captureDisplayAudio,
  describeFeedbackRisk,
  isLocalPlaybackSuppressed,
} from "/display-input.js";

const TRANSLATION_CALL_URL =
  "https://api.openai.com/v1/realtime/translations/calls";

const OUTPUT_TRANSCRIPT_EVENTS = new Set(["session.output_transcript.delta"]);
const INPUT_TRANSCRIPT_EVENTS = new Set(["session.input_transcript.delta"]);
const DISPLAY_SOURCE = "display";
const BLACKHOLE_SOURCE = "blackhole";

const audioSource = document.querySelector("#audioSource");
const targetLanguage = document.querySelector("#targetLanguage");
const startButton = document.querySelector("#startButton");
const stopButton = document.querySelector("#stopButton");
const audioMix = document.querySelector("#audioMix");
const mixValue = document.querySelector("#mixValue");
const originalMixLabel = document.querySelector("#originalMixLabel");
const translatedMixLabel = document.querySelector("#translatedMixLabel");
const statusDot = document.querySelector("#statusDot");
const statusText = document.querySelector("#statusText");
const inputMeter = document.querySelector("#inputMeter");
const queueProgress = document.querySelector("#queueProgress");
const translatedTranscript = document.querySelector("#translatedTranscript");
const eventLog = document.querySelector("#eventLog");
const captureState = document.querySelector("#captureState");
const chunksSent = document.querySelector("#chunksSent");
const activeInputFrames = document.querySelector("#activeInputFrames");
const peakInputLevel = document.querySelector("#peakInputLevel");
const outputAudioDeltas = document.querySelector("#outputAudioDeltas");
const transcriptDeltas = document.querySelector("#transcriptDeltas");
const lastEventType = document.querySelector("#lastEventType");
const inputMeterLabel = document.querySelector("#inputMeterLabel");
const guideSteps = document.querySelector("#guideSteps");

let peerConnection = null;
let dataChannel = null;
let inputStream = null;
let meterContext = null;
let meterSource = null;
let meterAnalyser = null;
let meterTimer = null;
let sourceAudio = null;
let translatedAudio = null;
let sourceMonitorEnabled = true;
let diagnostics = createEmptyDiagnostics();

applyAudioMix();
updateSourceUi();

audioMix.addEventListener("input", () => {
  applyAudioMix();
});

audioSource.addEventListener("change", () => {
  updateSourceUi();
});

startButton.addEventListener("click", async () => {
  clearTranscript();
  resetDiagnostics();
  sourceMonitorEnabled = true;
  setControls({ running: true });
  const source = audioSource.value;
  setStatus(
    source === DISPLAY_SOURCE
      ? "Choose a window, screen, or tab"
      : `Connecting to ${BLACKHOLE_DEVICE_LABEL}`,
    "idle",
  );

  try {
    inputStream = await captureSelectedInput(source);
    startSourceAudio(inputStream);
    startInputMeter(inputStream);

    setStatus("Creating Realtime Translation session", "idle");
    const session = await createSession(targetLanguage.value);

    setStatus("Connecting WebRTC", "idle");
    await connectRealtimeTranslation(session, inputStream);

    setStatus(
      source === DISPLAY_SOURCE
        ? "Translating shared audio"
        : "Translating BlackHole",
      "live",
    );
  } catch (error) {
    logEvent("error", error instanceof Error ? error.message : String(error));
    await stop("Stopped after startup error", "error");
  }
});

stopButton.addEventListener("click", async () => {
  await stop("Stopped", "idle");
});

async function createSession(language) {
  const response = await fetch("/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetLanguage: language }),
  });

  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error ?? "Failed to create session.");
  }

  return body;
}

async function connectRealtimeTranslation(session, stream) {
  peerConnection = new RTCPeerConnection();
  dataChannel = peerConnection.createDataChannel("oai-events");

  translatedAudio = new Audio();
  translatedAudio.autoplay = true;
  translatedAudio.playsInline = true;
  applyAudioMix();

  peerConnection.onconnectionstatechange = () => {
    diagnostics.connectionState = peerConnection?.connectionState ?? "closed";
    chunksSent.textContent = diagnostics.connectionState;
    logEvent("webrtc.connection", diagnostics.connectionState);
    updateDiagnostics();
  };

  peerConnection.oniceconnectionstatechange = () => {
    diagnostics.iceConnectionState =
      peerConnection?.iceConnectionState ?? "closed";
    queueProgress.value =
      diagnostics.iceConnectionState === "connected" ||
      diagnostics.iceConnectionState === "completed"
        ? 1
        : 0;
    updateDiagnostics();
  };

  peerConnection.ontrack = ({ streams }) => {
    diagnostics.remoteAudioTracks += 1;
    outputAudioDeltas.textContent = String(diagnostics.remoteAudioTracks);
    translatedAudio.srcObject = streams[0];
    applyAudioMix();
    void translatedAudio.play().catch((error) => {
      logEvent("audio.play", error.message);
    });
    logEvent("remote.audio", "track received");
    updateDiagnostics();
  };

  dataChannel.onopen = () => {
    diagnostics.dataChannelState = dataChannel?.readyState ?? "open";
    activeInputFrames.textContent = diagnostics.dataChannelState;
    logEvent("datachannel.open", "ok");
    updateDiagnostics();
  };
  dataChannel.onclose = () => {
    diagnostics.dataChannelState = "closed";
    activeInputFrames.textContent = "closed";
    logEvent("datachannel.close", "closed");
    updateDiagnostics();
  };
  dataChannel.onerror = () => {
    logEvent("datachannel.error", "error");
  };
  dataChannel.onmessage = handleRealtimeEvent;

  for (const track of stream.getAudioTracks()) {
    peerConnection.addTrack(track, stream);
  }

  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);

  const sdpResponse = await fetch(TRANSLATION_CALL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.client_secret}`,
      "Content-Type": "application/sdp",
    },
    body: offer.sdp,
  });

  const answerSdp = await sdpResponse.text();
  if (!sdpResponse.ok) {
    throw new Error(answerSdp);
  }

  await peerConnection.setRemoteDescription({
    type: "answer",
    sdp: answerSdp,
  });

  logEvent("webrtc.offer", `connected for ${session.targetLanguage}`);
}

async function captureBlackHoleInput() {
  const stream = await captureBlackHoleAudio(navigator.mediaDevices);
  const audioTracks = stream.getAudioTracks();

  if (audioTracks.length === 0) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(`${BLACKHOLE_DEVICE_LABEL} returned no audio track.`);
  }

  audioTracks[0].addEventListener(
    "ended",
    () => {
      void stop(`${BLACKHOLE_DEVICE_LABEL} capture ended`, "idle");
    },
    { once: true },
  );

  const audioSettings = audioTracks[0].getSettings?.() ?? {};
  const channelCount = audioSettings.channelCount ?? "unknown";
  const sampleRate = audioSettings.sampleRate ?? "unknown";
  captureState.textContent = `${BLACKHOLE_DEVICE_LABEL}, ${channelCount} ch, ${sampleRate} Hz`;
  logEvent(
    "capture.started",
    `device=${audioTracks[0].label || BLACKHOLE_DEVICE_LABEL}, channels=${channelCount}, sample rate=${sampleRate}`,
  );

  return stream;
}

async function captureDisplayInput() {
  const stream = await captureDisplayAudio(navigator.mediaDevices);
  const audioTrack = stream.getAudioTracks()[0];
  const videoTrack = stream.getVideoTracks()[0];
  const audioSettings = audioTrack.getSettings?.() ?? {};
  const videoSettings = videoTrack?.getSettings?.() ?? {};
  const surface = videoSettings.displaySurface ?? "shared source";
  const sampleRate = audioSettings.sampleRate ?? "unknown";

  // Play the captured audio locally only when Chrome muted the source's own
  // output. Otherwise the source is already audible and a local monitor would
  // double it, and for system audio it would also feed straight back in.
  sourceMonitorEnabled = isLocalPlaybackSuppressed(audioSettings, videoSettings);
  const feedbackRisk = describeFeedbackRisk(videoSettings);
  if (feedbackRisk) {
    logEvent("capture.feedback", feedbackRisk);
  } else if (!sourceMonitorEnabled) {
    logEvent(
      "capture.feedback",
      "Chrome did not suppress the tab's own playback, so the original is monitored by the tab itself.",
    );
  }

  (videoTrack ?? audioTrack).addEventListener(
    "ended",
    () => {
      void stop("Display sharing ended", "idle");
    },
    { once: true },
  );

  captureState.textContent = `${surface}, ${sampleRate} Hz`;
  logEvent(
    "capture.started",
    `source=${surface}, device=${audioTrack.label || "shared audio"}, sample rate=${sampleRate}`,
  );

  return stream;
}

function captureSelectedInput(source) {
  if (source === DISPLAY_SOURCE) {
    return captureDisplayInput();
  }
  if (source === BLACKHOLE_SOURCE) {
    return captureBlackHoleInput();
  }
  throw new Error(`Unsupported audio source: ${source}`);
}

function startInputMeter(stream) {
  meterContext = new AudioContext();
  meterSource = meterContext.createMediaStreamSource(stream);
  meterAnalyser = meterContext.createAnalyser();
  meterAnalyser.fftSize = 2048;
  meterSource.connect(meterAnalyser);

  const samples = new Float32Array(meterAnalyser.fftSize);
  meterTimer = window.setInterval(() => {
    meterAnalyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) {
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / samples.length);
    inputMeter.value = Math.min(1, rms * 12);
    diagnostics.peakInputLevel = Math.max(diagnostics.peakInputLevel, rms);
    peakInputLevel.textContent = diagnostics.peakInputLevel.toFixed(3);
  }, 100);
}

function startSourceAudio(stream) {
  sourceAudio = new Audio();
  sourceAudio.autoplay = true;
  sourceAudio.playsInline = true;
  sourceAudio.srcObject = stream;
  applyAudioMix();

  void sourceAudio.play().catch((error) => {
    logEvent("source.audio.play", error.message);
  });
}

function applyAudioMix() {
  const mix = buildAudioMixState(audioMix.value);

  audioMix.value = String(mix.translatedPercent);
  mixValue.textContent = mix.valueLabel;
  originalMixLabel.textContent = sourceMonitorEnabled
    ? mix.originalLabel
    : "Original plays from the source";
  translatedMixLabel.textContent = mix.translatedLabel;

  if (sourceAudio) {
    sourceAudio.volume = sourceMonitorEnabled ? mix.originalVolume : 0;
  }
  if (translatedAudio) {
    translatedAudio.volume = mix.translatedVolume;
  }
}

function handleRealtimeEvent(message) {
  let event;
  try {
    event = JSON.parse(message.data);
  } catch {
    logEvent("message", "Received non-JSON data channel message.");
    return;
  }

  diagnostics.lastEventType = event.type;
  lastEventType.textContent = event.type;

  if (event.type === "error") {
    logEvent("error", JSON.stringify(event.error ?? event));
    return;
  }

  if (OUTPUT_TRANSCRIPT_EVENTS.has(event.type) && typeof event.delta === "string") {
    diagnostics.transcriptDeltas += 1;
    appendTranslatedText(event.delta);
    updateDiagnostics();
    return;
  }

  if (INPUT_TRANSCRIPT_EVENTS.has(event.type) && typeof event.delta === "string") {
    logEvent("input", event.delta);
    return;
  }

  if (
    event.type === "session.created" ||
    event.type === "session.updated" ||
    event.type === "output_audio_buffer.started"
  ) {
    logEvent(event.type, "ok");
  }

  updateDiagnostics();
}

async function stop(message, state = "idle") {
  if (meterTimer) {
    window.clearInterval(meterTimer);
    meterTimer = null;
  }

  meterSource?.disconnect();
  meterAnalyser?.disconnect();
  meterSource = null;
  meterAnalyser = null;

  if (meterContext?.state !== "closed") {
    await meterContext?.close();
  }
  meterContext = null;

  dataChannel?.close();
  dataChannel = null;

  peerConnection?.close();
  peerConnection = null;

  if (sourceAudio) {
    sourceAudio.pause();
    sourceAudio.srcObject = null;
  }
  sourceAudio = null;

  inputStream?.getTracks().forEach((track) => track.stop());
  inputStream = null;

  if (translatedAudio) {
    translatedAudio.pause();
    translatedAudio.srcObject = null;
  }
  translatedAudio = null;

  sourceMonitorEnabled = true;
  applyAudioMix();

  inputMeter.value = 0;
  queueProgress.value = 0;
  setControls({ running: false });
  setStatus(message, state);
}

function setControls({ running }) {
  startButton.disabled = running;
  stopButton.disabled = !running;
  audioSource.disabled = running;
  targetLanguage.disabled = running;
}

function updateSourceUi() {
  const displayMode = audioSource.value === DISPLAY_SOURCE;
  startButton.textContent = displayMode
    ? "Choose source and start"
    : "Start translating BlackHole";
  inputMeterLabel.textContent = displayMode
    ? "Shared source audio"
    : `${BLACKHOLE_DEVICE_LABEL} input`;

  const steps = displayMode
    ? [
        "Allow Chrome in macOS Screen & System Audio Recording settings.",
        "Click Start and choose a browser tab, application window, or entire screen.",
        "Enable Share audio in the picker when Chrome offers it.",
        "Share a tab when you can. Window and screen capture record system audio, so translated speech loops back unless you wear headphones.",
      ]
    : [
        `Route the source application's audio to ${BLACKHOLE_DEVICE_LABEL}.`,
        "Click Start and allow microphone access when prompted.",
        "Keep Chrome output off BlackHole to avoid an audio loop.",
      ];

  guideSteps.replaceChildren(
    ...steps.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
}

function setStatus(message, state) {
  statusText.textContent = message;
  statusDot.className = `status-dot ${state === "live" ? "live" : ""} ${
    state === "error" ? "error" : ""
  }`;
}

function appendTranslatedText(text) {
  translatedTranscript.textContent += text;
  translatedTranscript.scrollTop = translatedTranscript.scrollHeight;
}

function clearTranscript() {
  translatedTranscript.textContent = "";
}

function createEmptyDiagnostics() {
  return {
    connectionState: "new",
    dataChannelState: "connecting",
    iceConnectionState: "new",
    lastEventType: "none",
    peakInputLevel: 0,
    remoteAudioTracks: 0,
    transcriptDeltas: 0,
  };
}

function resetDiagnostics() {
  diagnostics = createEmptyDiagnostics();
  captureState.textContent = "Starting";
  eventLog.textContent = "";
  updateDiagnostics();
}

function updateDiagnostics() {
  chunksSent.textContent = diagnostics.connectionState;
  activeInputFrames.textContent = diagnostics.dataChannelState;
  peakInputLevel.textContent = diagnostics.peakInputLevel.toFixed(3);
  outputAudioDeltas.textContent = String(diagnostics.remoteAudioTracks);
  transcriptDeltas.textContent = String(diagnostics.transcriptDeltas);
  lastEventType.textContent = diagnostics.lastEventType;
}

function logEvent(type, detail) {
  const entry = document.createElement("div");
  entry.className = "log-entry";
  entry.textContent = `[${new Date().toLocaleTimeString()}] ${type}: ${detail}`;
  eventLog.append(entry);
  eventLog.scrollTop = eventLog.scrollHeight;
}
