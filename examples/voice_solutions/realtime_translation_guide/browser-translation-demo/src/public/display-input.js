export function buildDisplayMediaOptions() {
  return {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      // Stop Chrome from also playing the captured source straight to the
      // speakers. Without this the original audio has two paths: the one this
      // app can attenuate, and an uncontrollable one at full volume.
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
