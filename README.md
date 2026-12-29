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
- **Key** (`src/lib/audio/key.ts`): adds up how much of each of the 12 notes is heard, then compares that with the typical note mix of all 24 major and minor keys. It listens in several frequency ranges and lets them vote.

There are no audio libraries involved. `npm test` checks both on generated music, along with the turntable's sound.

## The turntable

- Drag the record to scratch, move the arm to skip through the song, and use the pitch fader to play up to 8% faster or slower. Double-click the fader to reset it. Space starts and stops the record.
- As on a real deck, the fader changes speed and pitch together. The page shows the resulting BPM and how far the key moves.
- The deck is drawn with [three.js](https://threejs.org) (`src/app/turntable/`). The sound comes from an audio worklet (`public/deck-processor.js`) that can play at any speed, forward or backward.
- Songs are fully decoded into memory, so very long recordings such as hour-long mixes may be too big to play.

## Accuracy

Measured on 135 songs from a DJ library (mostly techno, house and UK garage), compared with the BPM and key tags in the files:

| | Matches the tag | Close | Off |
| --- | --- | --- | --- |
| **BPM** | 120 (89%) | 4 at double | 11 |
| **Key** | 75 (56%) | 27 in a related key | 33 |

- **BPM** matches when it's within 1 BPM or 1% of the tag, since the tags are whole numbers. Most of the misses are ambient or played live.
- **Key** is right in either the main answer or the "Next closest" one for 103 of the 135 (76%). Techno with little melody is the hardest. Related keys are a fifth away, the relative key, or the same note in the other mode. Treat the key as a good first guess.
- The tags can be wrong too: some 136 and 140 BPM techno is tagged at half speed.

## Limits

- BPM can come out at half or double what you'd tap, so the page shows those too. Songs under about 80 BPM tend to be doubled, and songs over about 155 halved.
- A minor key and its relative major (A minor and C major, for example) share the same notes and can be mixed up.
- One BPM and one key are reported per song, so tempo or key changes aren't picked up.
- Supported formats depend on the browser. MP3, WAV and M4A work widely. Uncompressed AIFF works everywhere, because hi-hat converts it to WAV itself (`src/lib/audio/aiff.ts`).

## License

[MIT](LICENSE)
