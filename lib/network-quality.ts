export type NetworkConnectionState = "connecting" | "connected" | "disconnected" | "error";
export type NetworkQualityGrade = "offline" | "poor" | "fair" | "good" | "excellent";

export interface NetworkQualityState {
  connection: NetworkConnectionState;
  latencyMs: number | null;
  jitterMs: number | null;
  grade: NetworkQualityGrade;
}

export function computeJitter(samples: number[]): number | null {
  if (samples.length < 2) {
    return null;
  }

  let totalDelta = 0;
  let deltas = 0;
  for (let i = 1; i < samples.length; i += 1) {
    totalDelta += Math.abs(samples[i] - samples[i - 1]);
    deltas += 1;
  }
  if (deltas === 0) {
    return null;
  }
  return Math.round(totalDelta / deltas);
}

export function gradeNetwork(connection: NetworkConnectionState, latencyMs: number | null, jitterMs: number | null): NetworkQualityGrade {
  if (connection !== "connected") {
    return "offline";
  }

  if (latencyMs === null) {
    return "fair";
  }

  const jitter = jitterMs ?? 0;
  if (latencyMs <= 60 && jitter <= 15) {
    return "excellent";
  }
  if (latencyMs <= 120 && jitter <= 25) {
    return "good";
  }
  if (latencyMs <= 220 && jitter <= 45) {
    return "fair";
  }
  return "poor";
}

export function describeNetwork(grade: NetworkQualityGrade): string {
  switch (grade) {
    case "excellent":
      return "Excellent";
    case "good":
      return "Bonne";
    case "fair":
      return "Moyenne";
    case "poor":
      return "Faible";
    default:
      return "Hors ligne";
  }
}
