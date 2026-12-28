/** Returns a function computing the magnitude spectrum of Hann-windowed frames. */
export function createSpectrum(size: number) {
  const half = size / 2;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  const window = new Float64Array(size);
  const reversed = new Uint32Array(size);
  const bits = Math.log2(size);

  for (let i = 0; i < half; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = Math.sin((2 * Math.PI * i) / size);
  }
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    for (let b = 0; b < bits; b++) {
      if (i & (1 << b)) reversed[i] |= 1 << (bits - 1 - b);
    }
  }

  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const magnitudes = new Float64Array(half);

  /** The returned array is reused by the next call. */
  return (samples: Float32Array, offset: number): Float64Array => {
    for (let i = 0; i < size; i++) {
      re[reversed[i]] = samples[offset + i] * window[i];
    }
    im.fill(0);

    for (let span = 1; span < size; span *= 2) {
      const stride = half / span;
      for (let start = 0; start < size; start += span * 2) {
        for (let k = 0; k < span; k++) {
          const a = start + k;
          const b = a + span;
          const c = cos[k * stride];
          const s = sin[k * stride];
          const tre = re[b] * c + im[b] * s;
          const tim = im[b] * c - re[b] * s;
          re[b] = re[a] - tre;
          im[b] = im[a] - tim;
          re[a] += tre;
          im[a] += tim;
        }
      }
    }

    for (let i = 0; i < half; i++) magnitudes[i] = Math.hypot(re[i], im[i]);
    return magnitudes;
  };
}
