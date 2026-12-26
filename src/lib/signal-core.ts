export interface SignalData {
  v: number;
  encoding: string;
  unitMs: number;
  intraGapUnits: number;
  letterGapUnits: number;
  loopGapUnits: number;
  groups: string[];
}

export interface SignalPhase {
  lit: boolean;
  durationMs: number;
}

export function buildSignalTimeline(signal: SignalData): SignalPhase[] {
  const phases: SignalPhase[] = [];
  const unit = signal.unitMs;
  signal.groups.forEach((group, groupIndex) => {
    const bits = [...group];
    bits.forEach((bit, bitIndex) => {
      phases.push({ lit: true, durationMs: (bit === "1" ? 3 : 1) * unit });
      if (bitIndex < bits.length - 1) {
        phases.push({ lit: false, durationMs: signal.intraGapUnits * unit });
      }
    });
    phases.push({
      lit: false,
      durationMs: (groupIndex < signal.groups.length - 1 ? signal.letterGapUnits : signal.loopGapUnits) * unit,
    });
  });
  return phases;
}
