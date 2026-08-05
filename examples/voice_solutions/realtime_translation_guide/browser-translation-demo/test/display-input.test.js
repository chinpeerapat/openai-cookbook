import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDisplayMediaOptions,
  captureDisplayAudio,
  describeFeedbackRisk,
  isLocalPlaybackSuppressed,
} from "../src/public/display-input.js";

function mockTrack() {
  return {
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
}

test("buildDisplayMediaOptions requests tabs, windows, screens, and audio", () => {
  const options = buildDisplayMediaOptions();

  assert.deepEqual(options, {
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
  });
  assert.equal(Object.hasOwn(options, "displaySurface"), false);
});

test("captureDisplayAudio returns a selected source with audio", async () => {
  const stream = {
    getAudioTracks: () => [mockTrack()],
    getTracks: () => [],
  };
  const calls = [];
  const mediaDevices = {
    async getDisplayMedia(options) {
      calls.push(options);
      return stream;
    },
  };

  assert.equal(await captureDisplayAudio(mediaDevices), stream);
  assert.deepEqual(calls, [buildDisplayMediaOptions()]);
});

test("captureDisplayAudio stops a selected source that has no audio", async () => {
  const videoTrack = mockTrack();
  const stream = {
    getAudioTracks: () => [],
    getTracks: () => [videoTrack],
  };

  await assert.rejects(
    captureDisplayAudio({
      async getDisplayMedia() {
        return stream;
      },
    }),
    /did not provide audio/i,
  );
  assert.equal(videoTrack.stopped, true);
});

test("captureDisplayAudio rejects unsupported browsers", async () => {
  await assert.rejects(captureDisplayAudio({}), /does not support/i);
});

test("isLocalPlaybackSuppressed only trusts a suppressed tab capture", () => {
  assert.equal(
    isLocalPlaybackSuppressed(
      { suppressLocalAudioPlayback: true },
      { displaySurface: "browser" },
    ),
    true,
  );
  assert.equal(
    isLocalPlaybackSuppressed({}, { displaySurface: "browser" }),
    false,
  );
  assert.equal(
    isLocalPlaybackSuppressed(
      { suppressLocalAudioPlayback: true },
      { displaySurface: "monitor" },
    ),
    false,
  );
  assert.equal(isLocalPlaybackSuppressed(undefined, undefined), false);
});

test("describeFeedbackRisk warns for system audio surfaces only", () => {
  assert.equal(describeFeedbackRisk({ displaySurface: "browser" }), null);
  assert.match(describeFeedbackRisk({ displaySurface: "monitor" }), /^Screen/);
  assert.match(describeFeedbackRisk({ displaySurface: "window" }), /^Window/);
  assert.match(describeFeedbackRisk(undefined), /headphones/);
});
