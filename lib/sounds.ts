type SoundKind = "move" | "capture" | "check" | "start" | "end";

// Tiny procedural audio engine (no external media assets required).
let audioContext: AudioContext | null = null;
let soundEnabled = true;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (!audioContext) {
    audioContext = new window.AudioContext();
  }
  return audioContext;
}

function beep(frequency: number, duration = 0.08, type: OscillatorType = "sine"): void {
  const ctx = getContext();
  if (!ctx) {
    return;
  }

  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.value = 0.05;

  oscillator.connect(gain);
  gain.connect(ctx.destination);

  oscillator.start();
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  oscillator.stop(ctx.currentTime + duration);
}

export function playSound(kind: SoundKind): void {
  if (!soundEnabled) {
    return;
  }

  switch (kind) {
    case "move":
      beep(560, 0.06, "triangle");
      break;
    case "capture":
      beep(330, 0.1, "sawtooth");
      break;
    case "check":
      beep(720, 0.09, "square");
      break;
    case "start":
      beep(620, 0.08, "triangle");
      setTimeout(() => beep(780, 0.08, "triangle"), 90);
      break;
    case "end":
      beep(400, 0.1, "sine");
      setTimeout(() => beep(300, 0.12, "sine"), 120);
      break;
    default:
      break;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}
