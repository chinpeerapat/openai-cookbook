# Browser Realtime Translation Demo

This is a small browser demo for one-way live translation. The server creates a
short-lived OpenAI Realtime Translation client secret, and the browser uses
WebRTC to send captured audio and play translated speech with captions.

Audio comes from one of two sources, chosen with the **Audio source** control:

- **Chrome tab** — the default. No setup beyond picking a tab.
- **System audio (BlackHole)** — translates everything the Mac plays, not just
  one tab. Requires the one-time setup below.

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

Open the local URL printed by the server. Choose a browser tab with audio, pick
the language you want to hear, and start translation.

## System audio on macOS (BlackHole)

Chrome on macOS cannot capture system audio through `getDisplayMedia()`, so this
mode captures from a virtual loopback device instead.

1. Install BlackHole:

   ```bash
   brew install blackhole-2ch
   ```

2. In **System Settings → Sound → Output**, select **BlackHole 2ch**.
3. Reload the demo, set **Audio source** to **System audio (BlackHole)**, and
   grant microphone permission when Chrome asks. The permission prompt is what
   makes device names visible; without it the device list is unnamed and
   BlackHole cannot be found.
4. Leave **Input device** on BlackHole 2ch and set **Play translation to** your
   speakers or headphones.
5. Play audio anywhere on the Mac and press start.

While the output device is BlackHole, the Mac plays no sound directly — the
demo is what you hear, and it routes both the original and translated audio to
the output device you picked. Set the output device back to your speakers when
you are done.

Do not create a Multi-Output Device combining BlackHole with your speakers for
this mode. The demo would capture its own translated speech and translate it
again. For the same reason BlackHole is never offered in the **Play translation
to** list.

## Audio mix

The app includes an Audio mix slider for balancing translated speech with the
original audio. By default, it plays 85% translated audio and 15% original
audio, matching the LiveKit demo. The slider applies to both audio sources.

When the selected source is a browser tab, the demo still requests
`suppressLocalAudioPlayback` in the `getDisplayMedia()` audio constraints.
If the browser honors that setting, the slider controls both the translated
audio and the original audio playback from this app. If the browser does not
support local playback suppression, the source tab may continue playing outside
the slider, so lower or mute the source tab if you hear too much original audio.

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

- In tab mode the browser uses `getDisplayMedia()` so the user explicitly
  chooses the source tab.
- In system audio mode the browser uses `getUserMedia()` against the chosen
  input device, and `setSinkId()` to keep playback off the captured device.
- WebRTC handles browser audio transport, so the browser does not need to
  resample audio or manually send PCM chunks.
