import assert from "node:assert/strict";
import test from "node:test";

import {
  hasBlackHoleInput,
  isBlackHoleLabel,
  pickDefaultInput,
  pickDefaultOutput,
  selectableInputs,
  selectableOutputs,
} from "../src/public/audio-devices.js";

const DEVICES = [
  { deviceId: "mic", kind: "audioinput", label: "MacBook Pro Microphone" },
  { deviceId: "bh-in", kind: "audioinput", label: "BlackHole 2ch" },
  { deviceId: "cam", kind: "videoinput", label: "FaceTime HD Camera" },
  { deviceId: "speakers", kind: "audiooutput", label: "MacBook Pro Speakers" },
  { deviceId: "bh-out", kind: "audiooutput", label: "BlackHole 2ch" },
];

test("isBlackHoleLabel matches regardless of case", () => {
  assert.equal(isBlackHoleLabel("BlackHole 2ch"), true);
  assert.equal(isBlackHoleLabel("blackhole 16ch"), true);
  assert.equal(isBlackHoleLabel("MacBook Pro Speakers"), false);
  assert.equal(isBlackHoleLabel(undefined), false);
});

test("selectableInputs keeps only audio inputs", () => {
  assert.deepEqual(
    selectableInputs(DEVICES).map((device) => device.deviceId),
    ["mic", "bh-in"],
  );
});

test("selectableOutputs excludes BlackHole to prevent a feedback loop", () => {
  assert.deepEqual(
    selectableOutputs(DEVICES).map((device) => device.deviceId),
    ["speakers"],
  );
});

test("pickDefaultInput prefers BlackHole", () => {
  assert.equal(pickDefaultInput(DEVICES), "bh-in");
});

test("pickDefaultInput returns null when BlackHole is absent", () => {
  const withoutBlackHole = DEVICES.filter(
    (device) => !isBlackHoleLabel(device.label),
  );
  assert.equal(pickDefaultInput(withoutBlackHole), null);
  assert.equal(hasBlackHoleInput(withoutBlackHole), false);
});

test("pickDefaultOutput never returns BlackHole", () => {
  assert.equal(pickDefaultOutput(DEVICES), "speakers");
  assert.equal(
    pickDefaultOutput([
      { deviceId: "bh-out", kind: "audiooutput", label: "BlackHole 2ch" },
    ]),
    null,
  );
});

test("device helpers tolerate an empty device list", () => {
  assert.deepEqual(selectableInputs([]), []);
  assert.deepEqual(selectableOutputs([]), []);
  assert.equal(pickDefaultInput([]), null);
  assert.equal(pickDefaultOutput([]), null);
  assert.equal(hasBlackHoleInput([]), false);
});
