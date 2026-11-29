// All sound is synthesized with WebAudio at play time — no audio files, nothing to load.
// A thud is filtered noise, a pop is a quick pitch drop, a boom is noise plus a falling
// sine, a win is a little arpeggio. The context is created on the first user gesture, so
// autoplay rules never block it.
export function createAudio() {
  let context = null;
  let muted = false;
  let noiseBuffer = null;

  function ensure() {
    if (context) return context;
    try {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return null;
      context = new AC();
      const length = Math.floor(context.sampleRate * 0.5);
      noiseBuffer = context.createBuffer(1, length, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    } catch {
      context = null;
    }
    return context;
  }

  function noise(duration, filterFreq, gainValue, when = 0) {
    const ctx = ensure();
    if (!ctx || muted || !noiseBuffer) return;
    const t = ctx.currentTime + when;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(t);
    source.stop(t + duration + 0.05);
  }

  function tone(freqFrom, freqTo, duration, type, gainValue, when = 0) {
    const ctx = ensure();
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  /** A soft knock, louder the harder the hit (strength 0..1). */
  function thud(strength) {
    if (strength <= 0.05) return;
    noise(0.09, 320 + strength * 500, 0.12 + strength * 0.35);
  }

  /** A joint snapping or a part popping off. */
  function snap() {
    tone(520, 140, 0.08, 'square', 0.08);
    noise(0.05, 2400, 0.1);
  }

  /** A click for the toolbar. */
  function click() {
    tone(880, 660, 0.05, 'sine', 0.07);
  }

  /** A spawn poof. */
  function poof() {
    noise(0.12, 900, 0.1);
    tone(300, 520, 0.09, 'sine', 0.06);
  }

  /** TNT: a deep boom with a long tail. */
  function boom() {
    noise(0.7, 420, 0.6);
    tone(160, 38, 0.6, 'sine', 0.5);
    noise(0.25, 3000, 0.2);
  }

  /** A short happy arpeggio for a finished challenge. */
  function win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => tone(n, n, 0.22, 'triangle', 0.12, i * 0.09));
  }

  function unlock() {
    ensure();
    if (context && context.state === 'suspended') void context.resume();
  }

  function setMuted(value) {
    muted = value;
  }

  function isMuted() {
    return muted;
  }

  return { unlock, thud, snap, click, poof, boom, win, setMuted, isMuted };
}
