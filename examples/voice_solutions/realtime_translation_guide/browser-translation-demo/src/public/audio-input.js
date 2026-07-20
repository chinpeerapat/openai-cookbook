export const BLACKHOLE_DEVICE_LABEL = "BlackHole 2ch";

export function findBlackHoleAudioInput(devices) {
  return devices.find(
    (device) =>
      device.kind === "audioinput" &&
      device.label.toLowerCase().includes(BLACKHOLE_DEVICE_LABEL.toLowerCase()),
  );
}

export function buildBlackHoleAudioConstraints(deviceId) {
  if (!deviceId) {
    throw new Error("BlackHole 2ch does not have an available device ID.");
  }

  return {
    audio: {
      deviceId: { exact: deviceId },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      sampleRate: { ideal: 48_000 },
    },
    video: false,
  };
}

export async function captureBlackHoleAudio(mediaDevices) {
  if (!mediaDevices?.getUserMedia || !mediaDevices?.enumerateDevices) {
    throw new Error("This browser does not support audio-input capture.");
  }

  let devices = await mediaDevices.enumerateDevices();
  let blackHole = findBlackHoleAudioInput(devices);

  if (!blackHole) {
    const permissionStream = await mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    permissionStream.getTracks().forEach((track) => track.stop());

    devices = await mediaDevices.enumerateDevices();
    blackHole = findBlackHoleAudioInput(devices);
  }

  if (!blackHole) {
    throw new Error(
      "BlackHole 2ch was not found. Confirm it is installed, restart the Mac if it was just installed, and allow Chrome microphone access.",
    );
  }

  return mediaDevices.getUserMedia(
    buildBlackHoleAudioConstraints(blackHole.deviceId),
  );
}
