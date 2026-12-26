import { buildSignalTimeline, type SignalData } from "../lib/signal-core";

export function startSignalLamp(lamp: HTMLElement, signal: SignalData): () => void {
  const timeline = buildSignalTimeline(signal);
  if (!timeline.length) return () => undefined;
  let index = 0;
  let timer = 0;

  function next(): void {
    const phase = timeline[index];
    lamp.classList.toggle("is-lit", phase.lit);
    index = (index + 1) % timeline.length;
    timer = window.setTimeout(next, phase.durationMs);
  }

  next();
  return () => window.clearTimeout(timer);
}
