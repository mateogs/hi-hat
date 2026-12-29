# hi-hat

Drop in a song and get its BPM and key, then play it on a 3D turntable. Everything runs in the browser, so the file never leaves your device.

**Try it:** https://hi-hat.vercel.app

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## How it works

- **BPM** (`src/lib/audio/tempo.ts`): finds the moments where notes and drums hit, then looks for the beat spacing that repeats best.
- **Key** (`src/lib/audio/key.ts`): adds up how much of each of the 12 notes is heard, then compares that with the typical note mix of all 24 major and minor keys.

There are no audio libraries involved. `npm test` checks both on generated music, along with the turntable's sound.

## The turntable

- Drag the record to scratch, move the arm to skip through the song, and use the pitch fader to play up to 8% faster or slower. Double-click the fader to reset it. Drag the volume knob up or down, or scroll on it. Space starts and stops the record.
- As on a real deck, the fader changes speed and pitch together. The page shows the resulting BPM and how far the key moves.
- The deck is drawn with [three.js](https://threejs.org) (`src/app/turntable/`). The sound comes from an audio worklet (`public/deck-processor.js`) that can play at any speed, forward or backward.
- Songs are fully decoded into memory, so very long recordings such as hour-long mixes may be too big to play.

## Accuracy

- **Key:** right for 13 of 21 commercial songs, compared with published keys. For 15 of the 21, the right key was either the main answer or the "Next closest" one. Treat the key as a good first guess.
- **BPM:** on generated songs from 66 to 190 BPM, every result was right, half or double. It hasn't been measured on a set of real songs yet.

## Limits

- BPM can come out at half or double what you'd tap, so the page shows those too. Songs under about 80 BPM tend to be doubled, and songs over about 155 halved.
- A minor key and its relative major (A minor and C major, for example) share the same notes and can be mixed up.
- One BPM and one key are reported per song, so tempo or key changes aren't picked up.
- Supported formats depend on the browser. MP3, WAV and M4A work widely. Uncompressed AIFF works everywhere, because hi-hat converts it to WAV itself (`src/lib/audio/aiff.ts`).

## License

[MIT](LICENSE)
