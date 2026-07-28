import assert from "node:assert/strict";
import test from "node:test";

async function importAudioMix() {
  try {
    return await import("../src/public/audio-mix.js");
  } catch (error) {
    assert.fail(
      `audio-mix.js should export browser audio mix helpers: ${error.message}`,
    );
  }
}

test("audio mix defaults to a boosted translation over quiet original audio", async () => {
  const { DEFAULT_TRANSLATED_MIX, DEFAULT_TRANSLATED_BOOST, buildAudioMixState } =
    await importAudioMix();

  assert.equal(DEFAULT_TRANSLATED_MIX, 85);
  assert.equal(DEFAULT_TRANSLATED_BOOST, 150);
  assert.deepEqual(
    buildAudioMixState(DEFAULT_TRANSLATED_MIX, DEFAULT_TRANSLATED_BOOST),
    {
      translatedPercent: 85,
      originalPercent: 15,
      boostPercent: 150,
      translatedVolume: 1.5,
      originalVolume: 0.3,
      valueLabel: "85% translated",
      boostLabel: "150% boost",
      translatedLabel: "Translated 150%",
      originalLabel: "Original 30%",
    },
  );
});

test("audio mix keeps the dominant side at full gain", async () => {
  const { buildAudioMixState } = await importAudioMix();

  assert.equal(buildAudioMixState(50, 100).translatedVolume, 1);
  assert.equal(buildAudioMixState(50, 100).originalVolume, 1);
  assert.equal(buildAudioMixState(100, 100).originalVolume, 0);
  assert.equal(buildAudioMixState(0, 100).translatedVolume, 0);
  assert.equal(buildAudioMixState(25, 100).translatedVolume, 0.5);
});

test("audio mix boost lifts the translation past the element volume cap", async () => {
  const { buildAudioMixState } = await importAudioMix();

  assert.equal(buildAudioMixState(85, 400).translatedVolume, 4);
  assert.equal(buildAudioMixState(85, 400).originalVolume, 0.3);
});

test("audio mix clamps slider values into valid volume percentages", async () => {
  const { buildAudioMixState } = await importAudioMix();

  assert.equal(buildAudioMixState("-1", 100).translatedPercent, 0);
  assert.equal(buildAudioMixState("101", 100).translatedPercent, 100);
  assert.equal(buildAudioMixState("not a number", 100).translatedPercent, 85);
});

test("audio mix clamps boost between unity and the maximum", async () => {
  const { buildAudioMixState, MAX_TRANSLATED_BOOST } = await importAudioMix();

  assert.equal(MAX_TRANSLATED_BOOST, 400);
  assert.equal(buildAudioMixState(85, "50").boostPercent, 100);
  assert.equal(buildAudioMixState(85, "9000").boostPercent, 400);
  assert.equal(buildAudioMixState(85, "not a number").boostPercent, 150);
});
