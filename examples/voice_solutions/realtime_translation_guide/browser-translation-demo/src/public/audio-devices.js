const BLACKHOLE_LABEL_PATTERN = /blackhole/i;

export function isBlackHoleLabel(label) {
  return typeof label === "string" && BLACKHOLE_LABEL_PATTERN.test(label);
}

export function selectableInputs(devices = []) {
  return devices.filter((device) => device.kind === "audioinput");
}

// BlackHole is never offered as an output. Routing translated speech back into
// the same virtual device the app captures from re-feeds it to the translator.
export function selectableOutputs(devices = []) {
  return devices.filter(
    (device) => device.kind === "audiooutput" && !isBlackHoleLabel(device.label),
  );
}

export function pickDefaultInput(devices = []) {
  const inputs = selectableInputs(devices);
  const blackHole = inputs.find((device) => isBlackHoleLabel(device.label));
  return blackHole?.deviceId ?? null;
}

export function pickDefaultOutput(devices = []) {
  return selectableOutputs(devices)[0]?.deviceId ?? null;
}

export function hasBlackHoleInput(devices = []) {
  return pickDefaultInput(devices) !== null;
}
