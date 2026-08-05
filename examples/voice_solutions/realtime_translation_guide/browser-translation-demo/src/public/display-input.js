export function buildDisplayMediaOptions() {
  return {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      suppressLocalAudioPlayback: true,
    },
    video: true,
    preferCurrentTab: false,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    monitorTypeSurfaces: "include",
    systemAudio: "include",
    windowAudio: "system",
  };
}

// Only a captured tab can have its own speaker output suppressed by Chrome.
// Window and screen captures pull system audio, so the source stays audible
// locally and anything this page plays is recaptured by the input stream.
export function isLocalPlaybackSuppressed(audioSettings, videoSettings) {
  if (videoSettings?.displaySurface !== "browser") {
    return false;
  }
  return audioSettings?.suppressLocalAudioPlayback === true;
}

export function describeFeedbackRisk(videoSettings) {
  const surface = videoSettings?.displaySurface;
  if (surface === "browser") {
    return null;
  }
  const label = surface === "monitor" ? "Screen" : "Window";
  return `${label} capture records system audio, so speaker output loops back into the translation. Use headphones.`;
}

export async function captureDisplayAudio(mediaDevices) {
  if (!mediaDevices?.getDisplayMedia) {
    throw new Error("This browser does not support window or screen capture.");
  }

  const stream = await mediaDevices.getDisplayMedia(buildDisplayMediaOptions());
  if (stream.getAudioTracks().length === 0) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(
      "The selected source did not provide audio. Enable Share audio in Chrome, allow Screen & System Audio Recording in macOS, or use BlackHole 2ch.",
    );
  }

  return stream;
}
