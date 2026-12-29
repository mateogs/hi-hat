// Plays a decoded song the way a turntable does: the playhead can speed up,
// slow down, stop or run backwards at any moment. Runs on the audio thread.
//
// Speeds are relative to normal playback, so 1 is 33⅓ rpm. Positions are in
// samples here and in seconds in every message.

const MOTOR_SLEW = 3; // speed change per second when the motor starts or brakes
const SLIP_SLEW = 14; // the same, when a released record catches the slipmat
const FOLLOW_TIME = 0.022; // how closely the record follows the hand, in seconds
const HAND_SMOOTHING = 0.004;
const FADE_TIME = 0.003;
const FULL_LEVEL_SPEED = 0.12; // a needle in a slow groove makes less sound
const REPORT_EVERY = 4; // blocks

class DeckProcessor extends AudioWorkletProcessor {
  channels = [];
  length = 0;
  position = 0;
  speed = 0;
  motor = false;
  pitch = 1;
  held = false;
  hand = 0;
  slipping = false;
  lifted = false;
  level = 0;
  jumpTo = null;
  blocks = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }) => this.receive(data);
  }

  receive(message) {
    switch (message.type) {
      case "load":
        this.channels = message.channels;
        this.length = message.channels[0]?.length ?? 0;
        this.position = 0;
        this.speed = 0;
        this.motor = false;
        this.held = false;
        this.lifted = false;
        this.jumpTo = null;
        break;
      case "motor":
        this.motor = message.on;
        break;
      case "pitch":
        this.pitch = message.value;
        break;
      case "hold":
        this.held = true;
        this.hand = message.position * sampleRate;
        break;
      case "release":
        this.held = false;
        this.slipping = true;
        break;
      case "lift":
        this.lifted = message.on;
        break;
      case "seek":
        this.jumpTo = message.position * sampleRate;
        break;
    }
  }

  process(_inputs, [output]) {
    if (this.length > 0) this.render(output);
    if (++this.blocks % REPORT_EVERY === 0) {
      this.port.postMessage({
        type: "position",
        position: (this.jumpTo ?? this.position) / sampleRate,
        speed: this.speed,
      });
    }
    return true;
  }

  render(output) {
    const last = this.length - 1;
    const handEase = 1 - Math.exp(-1 / (HAND_SMOOTHING * sampleRate));
    const fade = 1 - Math.exp(-1 / (FADE_TIME * sampleRate));

    for (let i = 0; i < output[0].length; i++) {
      if (this.held) {
        const wanted = (this.hand - this.position) / (FOLLOW_TIME * sampleRate);
        this.speed += (wanted - this.speed) * handEase;
      } else {
        const wanted = this.motor ? this.pitch : 0;
        const step = (this.slipping ? SLIP_SLEW : MOTOR_SLEW) / sampleRate;
        const gap = wanted - this.speed;
        if (Math.abs(gap) <= step) {
          this.speed = wanted;
          this.slipping = false;
        } else {
          this.speed += Math.sign(gap) * step;
        }
      }

      const audible =
        this.lifted || this.jumpTo !== null
          ? 0
          : Math.min(1, Math.abs(this.speed) / FULL_LEVEL_SPEED);
      this.level += (audible - this.level) * fade;
      // Jump only once the old spot has faded out, so seeking never clicks.
      if (this.jumpTo !== null && this.level < 0.01) {
        this.position = Math.min(last, Math.max(0, this.jumpTo));
        this.jumpTo = null;
      }

      for (let c = 0; c < output.length; c++) {
        const samples = this.channels[Math.min(c, this.channels.length - 1)];
        output[c][i] = interpolate(samples, this.position) * this.level;
      }

      this.position += this.speed;
      if (this.position < 0) this.position = 0;
      if (this.position >= last) {
        this.position = last;
        if (this.motor && !this.held && this.jumpTo === null) {
          this.motor = false;
          this.port.postMessage({ type: "ended" });
        }
      }
    }
  }
}

/** Four-point Hermite interpolation between samples. */
function interpolate(samples, position) {
  const i = Math.floor(position);
  const t = position - i;
  const b = samples[i];
  const a = i > 0 ? samples[i - 1] : b;
  const c = i + 1 < samples.length ? samples[i + 1] : b;
  const d = i + 2 < samples.length ? samples[i + 2] : c;
  const slope = (c - a) / 2;
  const bend = a - 2.5 * b + 2 * c - d / 2;
  const twist = (d - a) / 2 + 1.5 * (b - c);
  return ((twist * t + bend) * t + slope) * t + b;
}

registerProcessor("deck", DeckProcessor);
