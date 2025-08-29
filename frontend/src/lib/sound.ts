let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  return audioCtx;
}

async function ensureContext(): Promise<AudioContext | null> {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch {}
  }
  return ctx;
}

export async function playMoveSound(): Promise<void> {
  const ctx = await ensureContext();
  if (!ctx) return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(550, t0);
  try { osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.06); } catch {}
  gain.gain.setValueAtTime(0.0001, t0);
  try { gain.gain.exponentialRampToValueAtTime(0.15, t0 + 0.02); } catch { gain.gain.linearRampToValueAtTime(0.15, t0 + 0.02); }
  try { gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); } catch { gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.12); }
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.14);
}

export async function playEndMassSound(): Promise<void> {
  const ctx = await ensureContext();
  if (!ctx) return;
  const t0 = ctx.currentTime;

  const makeTone = (freq: number, start: number, dur: number, gainVal = 0.22, type: OscillatorType = 'triangle') => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0 + start);
    g.gain.setValueAtTime(0.0001, t0 + start);
    try { g.gain.exponentialRampToValueAtTime(gainVal, t0 + start + 0.02); } catch { g.gain.linearRampToValueAtTime(gainVal, t0 + start + 0.02); }
    try { g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur); } catch { g.gain.linearRampToValueAtTime(0.0001, t0 + start + dur); }
    o.connect(g).connect(ctx.destination);
    o.start(t0 + start);
    o.stop(t0 + start + dur + 0.02);
  };

  // Tono grave + segundo tono ligeramente disonante, sensación de fin/alerta
  makeTone(220, 0, 0.28, 0.26, 'sawtooth');
  makeTone(174.61, 0.12, 0.36, 0.22, 'sine');
}
