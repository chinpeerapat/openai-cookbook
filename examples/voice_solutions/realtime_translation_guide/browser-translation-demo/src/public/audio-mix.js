export const DEFAULT_TRANSLATED_MIX = 85;
export const DEFAULT_TRANSLATED_BOOST = 150;
export const MAX_TRANSLATED_BOOST = 400;

function round(value) {
  return Number(value.toFixed(3));
}

export function clampTranslatedMix(value) {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_TRANSLATED_MIX;
  }
  return Math.min(100, Math.max(0, parsed));
}

export function clampTranslatedBoost(value) {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_TRANSLATED_BOOST;
  }
  return Math.min(MAX_TRANSLATED_BOOST, Math.max(100, parsed));
}

export function buildAudioMixState(value, boost) {
  const translatedPercent = clampTranslatedMix(value);
  const boostPercent = clampTranslatedBoost(boost);
  const originalPercent = 100 - translatedPercent;

  // Crossfade instead of a straight split: the dominant side stays at full
  // gain and only the quieter side is attenuated. The old split played an
  // 85% mix at 0.85 gain even though nothing else needed the headroom.
  const originalVolume = round(Math.min(1, originalPercent / 50));
  const translatedVolume = round(
    Math.min(1, translatedPercent / 50) * (boostPercent / 100),
  );

  return {
    translatedPercent,
    originalPercent,
    boostPercent,
    translatedVolume,
    originalVolume,
    valueLabel: `${translatedPercent}% translated`,
    boostLabel: `${boostPercent}% boost`,
    translatedLabel: `Translated ${Math.round(translatedVolume * 100)}%`,
    originalLabel: `Original ${Math.round(originalVolume * 100)}%`,
  };
}
