# Browser Realtime Translation Demo

This is a small browser demo for one-way live translation from a browser tab,
application window, entire screen, or BlackHole 2ch loopback input. The server
creates a short-lived OpenAI Realtime Translation client secret, and the browser
uses WebRTC to send captured audio and play translated speech with captions.

## Setup

Create a local `.env` file in this demo folder using `.env.example` as the list
of required variables.

Required:

```bash
OPENAI_API_KEY=your-openai-api-key
```

Optional:

```bash
OPENAI_TRANSLATION_MODEL=gpt-realtime-translate
OPENAI_INPUT_TRANSCRIPTION_MODEL=gpt-realtime-whisper
PORT=5173
HOST=127.0.0.1
```

## Run

From the cookbook repo root:

```bash
cd examples/voice_solutions/realtime_translation_guide/browser-translation-demo
npm install
npm run dev
```

Open the local URL printed by the server, choose an audio source and the language
you want to hear, then start translation.

### Window, screen, or browser tab

This is the default mode. Allow Chrome under **System Settings > Privacy &
Security > Screen & System Audio Recording**, click Start, and select a browser
tab, application window, or entire screen. Enable **Share audio** in Chrome when
the picker offers it. Some surfaces and browser versions may not provide an
audio track; the app will stop with a clear message when that happens.

### BlackHole 2ch

Choose `BlackHole 2ch` when display capture cannot provide the audio you need.
The first run asks for microphone access so the browser can discover audio-input
device names. The app then selects `BlackHole 2ch` by its exact device ID.

Route the source application's output to `BlackHole 2ch` before starting. Keep
Chrome's translated-audio output on speakers or headphones, not BlackHole, to
avoid feeding the translation back into its own input. If BlackHole was just
installed and does not appear, restart the Mac first.

## Audio mix

The Audio mix slider crossfades translated speech against the original captured
audio: the dominant side stays at full gain and only the quieter side is
attenuated. The default 85% setting plays the translation at full level with the
original ducked to 30%.

Both streams run through Web Audio gain nodes rather than `HTMLMediaElement`
volume, so the Translated boost slider can push the translation up to 4x — past
the 1.0 cap a media element imposes. A limiter on the mix keeps a boosted
translation from clipping.

In window, screen, and tab mode the capture requests
`suppressLocalAudioPlayback`, which stops Chrome from also playing the captured
source straight to the speakers. Without it the original audio reaches your ears
on a second path the mix slider cannot touch, and it drowns out the translation.

In BlackHole mode, do not route Chrome's output back to BlackHole while source
monitoring is active, because that creates a feedback loop.

## Validation

From the cookbook repo root:

```bash
cd examples/voice_solutions/realtime_translation_guide/browser-translation-demo
npm test
```

To run a live API smoke test:

```bash
npm run smoke
```

## Notes

- Display mode uses `getDisplayMedia()` without restricting the picker to a
  preferred surface type and requests window/system audio.
- BlackHole mode uses `getUserMedia()` with the exact `BlackHole 2ch` device ID.
- WebRTC handles browser audio transport, so the browser does not need to
  resample BlackHole audio or manually send PCM chunks.
