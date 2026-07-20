import assert from "node:assert/strict";
import test from "node:test";

import {
  BLACKHOLE_DEVICE_LABEL,
  buildBlackHoleAudioConstraints,
  captureBlackHoleAudio,
  findBlackHoleAudioInput,
} from "../src/public/audio-input.js";

function mockStream(label = "") {
  const track = {
    label,
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };

  return {
    track,
    getTracks() {
      return [track];
    },
  };
}

test("findBlackHoleAudioInput finds BlackHole 2ch case-insensitively", () => {
  const device = {
    kind: "audioinput",
    label: "BlackHole 2ch (Virtual)",
    deviceId: "blackhole-id",
  };

  assert.equal(
    findBlackHoleAudioInput([
      { kind: "audioinput", label: "MacBook Pro Microphone", deviceId: "mic-id" },
      device,
    ]),
    device,
  );
  assert.equal(
    findBlackHoleAudioInput([
      { kind: "audiooutput", label: BLACKHOLE_DEVICE_LABEL, deviceId: "output-id" },
    ]),
    undefined,
  );
});

test("buildBlackHoleAudioConstraints selects the exact device without processing", () => {
  assert.deepEqual(buildBlackHoleAudioConstraints("blackhole-id"), {
    audio: {
      deviceId: { exact: "blackhole-id" },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      sampleRate: { ideal: 48_000 },
    },
    video: false,
  });
  assert.throws(() => buildBlackHoleAudioConstraints(""), /device ID/i);
});

test("captureBlackHoleAudio unlocks labels, stops the permission stream, and captures BlackHole", async () => {
  const permissionStream = mockStream("Default microphone");
  const blackHoleStream = mockStream(BLACKHOLE_DEVICE_LABEL);
  let enumerateCalls = 0;
  const getUserMediaCalls = [];
  const mediaDevices = {
    async enumerateDevices() {
      enumerateCalls += 1;
      if (enumerateCalls === 1) {
        return [{ kind: "audioinput", label: "", deviceId: "default" }];
      }
      return [
        {
          kind: "audioinput",
          label: BLACKHOLE_DEVICE_LABEL,
          deviceId: "blackhole-id",
        },
      ];
    },
    async getUserMedia(constraints) {
      getUserMediaCalls.push(constraints);
      return getUserMediaCalls.length === 1 ? permissionStream : blackHoleStream;
    },
  };

  const result = await captureBlackHoleAudio(mediaDevices);

  assert.equal(result, blackHoleStream);
  assert.equal(permissionStream.track.stopped, true);
  assert.equal(getUserMediaCalls.length, 2);
  assert.deepEqual(
    getUserMediaCalls[1],
    buildBlackHoleAudioConstraints("blackhole-id"),
  );
});

test("captureBlackHoleAudio uses a visible BlackHole device without a permission probe", async () => {
  const blackHoleStream = mockStream(BLACKHOLE_DEVICE_LABEL);
  const calls = [];
  const mediaDevices = {
    async enumerateDevices() {
      return [
        {
          kind: "audioinput",
          label: BLACKHOLE_DEVICE_LABEL,
          deviceId: "blackhole-id",
        },
      ];
    },
    async getUserMedia(constraints) {
      calls.push(constraints);
      return blackHoleStream;
    },
  };

  assert.equal(await captureBlackHoleAudio(mediaDevices), blackHoleStream);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], buildBlackHoleAudioConstraints("blackhole-id"));
});

test("captureBlackHoleAudio explains how to recover when BlackHole is unavailable", async () => {
  const permissionStream = mockStream("Default microphone");
  const mediaDevices = {
    async enumerateDevices() {
      return [
        { kind: "audioinput", label: "MacBook Pro Microphone", deviceId: "mic-id" },
      ];
    },
    async getUserMedia() {
      return permissionStream;
    },
  };

  await assert.rejects(
    captureBlackHoleAudio(mediaDevices),
    /BlackHole 2ch was not found/i,
  );
  assert.equal(permissionStream.track.stopped, true);
});
