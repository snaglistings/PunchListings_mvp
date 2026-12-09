/**
 * Read-only production monitoring and alert-readiness evaluator (PROD-11).
 * Evaluates health, database readiness, outbox uncertain-delivery backlog,
 * and supervisor restart pressure without exposing secrets or mutating state.
 */

export function evaluateMonitoringReadiness({
  appHealthOk = false,
  backendHealthOk = false,
  dbReadinessOk = false,
  uncertainOutboxCount = 0,
  failedPaymentRecoveryCount = 0,
  supervisorRestartCount = 0,
  maxAllowedRestarts = 3,
} = {}) {
  const alerts = [];
  if (!appHealthOk) alerts.push({ severity: 'critical', code: 'FRONTEND_UNHEALTHY' });
  if (!backendHealthOk) alerts.push({ severity: 'critical', code: 'BACKEND_UNHEALTHY' });
  if (!dbReadinessOk) alerts.push({ severity: 'critical', code: 'DATABASE_READINESS_FAILED' });
  if (uncertainOutboxCount > 0) {
    alerts.push({ severity: 'warning', code: 'EMAIL_OUTBOX_UNCERTAIN_BACKLOG', count: uncertainOutboxCount });
  }
  if (failedPaymentRecoveryCount > 0) {
    alerts.push({ severity: 'critical', code: 'PAYMENT_RECOVERY_BACKLOG', count: failedPaymentRecoveryCount });
  }
  if (supervisorRestartCount >= maxAllowedRestarts) {
    alerts.push({ severity: 'critical', code: 'SUPERVISOR_RESTART_BUDGET_EXHAUSTED', count: supervisorRestartCount });
  } else if (supervisorRestartCount > 0) {
    alerts.push({ severity: 'warning', code: 'SUPERVISOR_SERVICE_RESTARTED', count: supervisorRestartCount });
  }

  const hasCritical = alerts.some((a) => a.severity === 'critical');
  const hasWarning = alerts.some((a) => a.severity === 'warning');
  return {
    status: hasCritical ? 'critical' : hasWarning ? 'degraded' : 'healthy',
    readyForTraffic: !hasCritical,
    alerts,
  };
}
