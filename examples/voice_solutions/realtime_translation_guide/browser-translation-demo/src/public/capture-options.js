const RAW_AUDIO_PROCESSING = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

export function buildDisplayMediaOptions(supportedConstraints = {}) {
  const audio = { ...RAW_AUDIO_PROCESSING };

  if (supportedConstraints.suppressLocalAudioPlayback) {
    audio.suppressLocalAudioPlayback = true;
  }

  return {
    preferCurrentTab: false,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    systemAudio: "include",
    video: {
      displaySurface: "browser",
    },
    audio,
  };
}
// getUserMedia turns echo cancellation, noise suppression and gain control on by
// default. On a loopback device they degrade the audio the translator receives,
// so each one is switched off explicitly rather than left to the browser.
export function buildUserMediaOptions(deviceId) {
  if (typeof deviceId !== "string" || !deviceId) {
    throw new Error("An input device id is required.");
  }

  return {
    video: false,
    audio: {
      deviceId: { exact: deviceId },
      ...RAW_AUDIO_PROCESSING,
    },
  };
}
