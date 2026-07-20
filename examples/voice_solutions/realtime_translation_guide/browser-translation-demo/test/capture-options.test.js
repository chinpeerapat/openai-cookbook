import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDisplayMediaOptions,
  buildUserMediaOptions,
} from "../src/public/capture-options.js";

test("buildDisplayMediaOptions requests local playback suppression when supported", () => {
  const options = buildDisplayMediaOptions({ suppressLocalAudioPlayback: true });

  assert.equal(options.audio.suppressLocalAudioPlayback, true);
  assert.equal(options.audio.echoCancellation, false);
  assert.equal(options.video.displaySurface, "browser");
});

test("buildDisplayMediaOptions omits local playback suppression when unsupported", () => {
  const options = buildDisplayMediaOptions({});

  assert.equal(Object.hasOwn(options.audio, "suppressLocalAudioPlayback"), false);
});

test("buildUserMediaOptions pins the exact device and disables audio processing", () => {
  const options = buildUserMediaOptions("blackhole-device-id");

  assert.deepEqual(options.audio.deviceId, { exact: "blackhole-device-id" });
  assert.equal(options.audio.echoCancellation, false);
  assert.equal(options.audio.noiseSuppression, false);
  assert.equal(options.audio.autoGainControl, false);
  assert.equal(options.video, false);
});

test("buildUserMediaOptions requires a device id", () => {
  assert.throws(() => buildUserMediaOptions(""), /input device id is required/);
  assert.throws(() => buildUserMediaOptions(undefined), /input device id is required/);
});
