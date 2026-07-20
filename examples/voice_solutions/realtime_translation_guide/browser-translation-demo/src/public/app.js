import { buildAudioMixState } from "/audio-mix.js";
import {
  buildDisplayMediaOptions,
  buildUserMediaOptions,
} from "/capture-options.js";
import {
  hasBlackHoleInput,
  pickDefaultInput,
  pickDefaultOutput,
  selectableInputs,
  selectableOutputs,
} from "/audio-devices.js";

const TRANSLATION_CALL_URL =
  "https://api.openai.com/v1/realtime/translations/calls";

const OUTPUT_TRANSCRIPT_EVENTS = new Set(["session.output_transcript.delta"]);
const INPUT_TRANSCRIPT_EVENTS = new Set(["session.input_transcript.delta"]);

const targetLanguage = document.querySelector("#targetLanguage");
const captureMode = document.querySelector("#captureMode");
const inputDevice = document.querySelector("#inputDevice");
const outputDevice = document.querySelector("#outputDevice");
const inputDeviceField = document.querySelector("#inputDeviceField");
const outputDeviceField = document.querySelector("#outputDeviceField");
const deviceHint = document.querySelector("#deviceHint");
const inputMeterLabel = document.querySelector("#inputMeterLabel");
const tabSteps = document.querySelector("#tabSteps");
const deviceSteps = document.querySelector("#deviceSteps");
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

let peerConnection = null;
let dataChannel = null;
let captureStream = null;
let meterContext = null;
let meterSource = null;
let meterAnalyser = null;
let meterTimer = null;
let sourceAudio = null;
let translatedAudio = null;
let diagnostics = createEmptyDiagnostics();
let devicesLoaded = false;

applyAudioMix();
applyCaptureMode();

audioMix.addEventListener("input", () => {
  applyAudioMix();
});

captureMode.addEventListener("change", () => {
  applyCaptureMode();
  if (isDeviceMode() && !devicesLoaded) {
    void loadAudioDevices();
  } else {
    updateStartAvailability();
  }
});

inputDevice.addEventListener("change", updateStartAvailability);
outputDevice.addEventListener("change", updateStartAvailability);

navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  if (isDeviceMode() && devicesLoaded && !captureStream) {
    void loadAudioDevices();
  }
});

startButton.addEventListener("click", async () => {
  clearTranscript();
  resetDiagnostics();
  setControls({ running: true });
  setStatus(
    isDeviceMode() ? "Opening input device" : "Pick a browser tab with audio",
    "idle",
  );

  try {
    captureStream = isDeviceMode()
      ? await captureDeviceAudio()
      : await captureTabAudio();
    await startSourceAudio(captureStream);
    startInputMeter(captureStream);

    setStatus("Creating Realtime Translation session", "idle");
    const session = await createSession(targetLanguage.value);

    setStatus("Connecting WebRTC", "idle");
    await connectRealtimeTranslation(session, captureStream);

    setStatus("Translating tab audio", "live");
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
  await applyOutputSink(translatedAudio);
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

function isDeviceMode() {
  return captureMode.value === "device";
}

function applyCaptureMode() {
  const deviceMode = isDeviceMode();

  inputDeviceField.hidden = !deviceMode;
  outputDeviceField.hidden = !deviceMode;
  deviceHint.hidden = !deviceMode || !deviceHint.textContent;
  tabSteps.hidden = deviceMode;
  deviceSteps.hidden = !deviceMode;
  inputMeterLabel.textContent = deviceMode
    ? "Captured system audio"
    : "Captured tab audio";
  startButton.textContent = deviceMode
    ? "Start translating system audio"
    : "Choose tab to start translating";
}

// Leaves the device selects empty on failure, which keeps the start button
// disabled through updateStartAvailability().
async function loadAudioDevices() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) {
      throw new Error("This browser cannot enumerate audio devices.");
    }

    // Device labels are blank until microphone permission is granted, and the
    // labels are the only way to find BlackHole. This probe stream exists purely
    // to unlock them.
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach((track) => track.stop());

    const devices = await navigator.mediaDevices.enumerateDevices();
    fillDeviceSelect(
      inputDevice,
      selectableInputs(devices),
      pickDefaultInput(devices),
    );
    fillDeviceSelect(
      outputDevice,
      selectableOutputs(devices),
      pickDefaultOutput(devices),
    );
    devicesLoaded = true;

    if (!hasBlackHoleInput(devices)) {
      setDeviceHint(
        "BlackHole was not detected. Install it with `brew install blackhole-2ch`, then set the macOS output device to BlackHole 2ch. See the README.",
      );
    } else if (outputDevice.options.length === 0) {
      setDeviceHint("No output device is available for translated audio.");
    } else {
      setDeviceHint("");
    }
  } catch (error) {
    setDeviceHint(`Could not list audio devices: ${error.message}`);
  } finally {
    updateStartAvailability();
  }
}

function fillDeviceSelect(select, devices, defaultDeviceId) {
  select.replaceChildren();

  for (const device of devices) {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || device.deviceId;
    select.append(option);
  }

  if (defaultDeviceId) {
    select.value = defaultDeviceId;
  }
}

function setDeviceHint(message) {
  deviceHint.textContent = message;
  deviceHint.hidden = !message || !isDeviceMode();
}

function updateStartAvailability() {
  startButton.disabled = isDeviceMode()
    ? !inputDevice.value || !outputDevice.value
    : false;
}

async function captureDeviceAudio() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support audio device capture.");
  }

  if (!inputDevice.value) {
    throw new Error("Pick an input device such as BlackHole 2ch.");
  }

  const stream = await navigator.mediaDevices.getUserMedia(
    buildUserMediaOptions(inputDevice.value),
  );

  const audioTracks = stream.getAudioTracks();
  if (audioTracks.length === 0) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("The selected input device produced no audio track.");
  }

  audioTracks[0].addEventListener(
    "ended",
    () => {
      void stop("Input device stopped", "idle");
    },
    { once: true },
  );

  const label = audioTracks[0].label || inputDevice.value;
  captureState.textContent = `device=${label}, audio=${audioTracks[0].readyState}`;
  logEvent("capture.started", `input device=${label}`);

  return stream;
}

async function captureTabAudio() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("This browser does not support tab audio capture.");
  }

  const supportedConstraints =
    navigator.mediaDevices.getSupportedConstraints?.() ?? {};
  const stream = await navigator.mediaDevices.getDisplayMedia(
    buildDisplayMediaOptions(supportedConstraints),
  );

  const audioTracks = stream.getAudioTracks();
  const videoTracks = stream.getVideoTracks();

  if (audioTracks.length === 0) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("No tab audio was shared. Pick a Chrome tab and enable tab audio.");
  }

  audioTracks[0].addEventListener(
    "ended",
    () => {
      void stop("Tab audio sharing ended", "idle");
    },
    { once: true },
  );

  const audioSettings = audioTracks[0].getSettings?.() ?? {};
  const suppressed =
    typeof audioSettings.suppressLocalAudioPlayback === "boolean"
      ? String(audioSettings.suppressLocalAudioPlayback)
      : "unknown";
  captureState.textContent = `audio=${audioTracks[0].readyState}, video=${videoTracks.length}, suppressed=${suppressed}`;
  logEvent(
    "capture.started",
    `audio tracks=${audioTracks.length}, video tracks=${videoTracks.length}, suppressed=${suppressed}`,
  );

  return stream;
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

async function startSourceAudio(stream) {
  sourceAudio = new Audio();
  sourceAudio.autoplay = true;
  sourceAudio.playsInline = true;
  sourceAudio.srcObject = stream;
  await applyOutputSink(sourceAudio);
  applyAudioMix();

  void sourceAudio.play().catch((error) => {
    logEvent("source.audio.play", error.message);
  });
}

// In device mode the macOS output device is BlackHole itself, so anything left
// on the default sink would be captured and translated again. Routing playback
// to a real output breaks that loop, and a failure here must stop the run
// rather than fall back to the default sink.
async function applyOutputSink(element) {
  if (!isDeviceMode()) {
    return;
  }

  const sinkId = outputDevice.value;
  if (!sinkId) {
    throw new Error("Pick an output device for translated audio.");
  }

  if (typeof element.setSinkId !== "function") {
    throw new Error(
      "This browser cannot route audio to a chosen output device (setSinkId).",
    );
  }

  await element.setSinkId(sinkId);
}

function applyAudioMix() {
  const mix = buildAudioMixState(audioMix.value);

  audioMix.value = String(mix.translatedPercent);
  mixValue.textContent = mix.valueLabel;
  originalMixLabel.textContent = mix.originalLabel;
  translatedMixLabel.textContent = mix.translatedLabel;

  if (sourceAudio) {
    sourceAudio.volume = mix.originalVolume;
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

  captureStream?.getTracks().forEach((track) => track.stop());
  captureStream = null;

  if (translatedAudio) {
    translatedAudio.pause();
    translatedAudio.srcObject = null;
  }
  translatedAudio = null;

  inputMeter.value = 0;
  queueProgress.value = 0;
  setControls({ running: false });
  setStatus(message, state);
}

function setControls({ running }) {
  startButton.disabled = running;
  stopButton.disabled = !running;
  targetLanguage.disabled = running;
  captureMode.disabled = running;
  inputDevice.disabled = running;
  outputDevice.disabled = running;

  if (!running) {
    updateStartAvailability();
  }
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
