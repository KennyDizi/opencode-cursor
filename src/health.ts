export interface HealthStatus {
  status: "ok" | "degraded" | "error";
  timestamp: string;
  uptime: number;
}

export interface ReadinessStatus extends HealthStatus {
  auth: "ready" | "not_authenticated";
  activeBridges: number;
}

export function getLiveness(): HealthStatus {
  return {
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
  };
}

export function getReadiness(isAuthenticated: boolean, activeBridgeCount: number): ReadinessStatus {
  const base = getLiveness();
  return {
    ...base,
    status: isAuthenticated ? "ok" : "degraded",
    auth: isAuthenticated ? "ready" : "not_authenticated",
    activeBridges: activeBridgeCount,
  };
}
