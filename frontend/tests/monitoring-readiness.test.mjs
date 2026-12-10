import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMonitoringReadiness } from '../lib/monitoring-readiness.mjs';

test('PROD-11 monitoring readiness distinguishes healthy, degraded, and critical states', () => {
  const healthy = evaluateMonitoringReadiness({
    appHealthOk: true,
    backendHealthOk: true,
    dbReadinessOk: true,
  });
  assert.equal(healthy.status, 'healthy');
  assert.equal(healthy.readyForTraffic, true);
  assert.equal(healthy.alerts.length, 0);

  const degraded = evaluateMonitoringReadiness({
    appHealthOk: true,
    backendHealthOk: true,
    dbReadinessOk: true,
    uncertainOutboxCount: 2,
    supervisorRestartCount: 1,
  });
  assert.equal(degraded.status, 'degraded');
  assert.equal(degraded.readyForTraffic, true);
  assert.equal(degraded.alerts.length, 2);

  const critical = evaluateMonitoringReadiness({
    appHealthOk: true,
    backendHealthOk: false,
    dbReadinessOk: false,
    failedPaymentRecoveryCount: 1,
    supervisorRestartCount: 3,
  });
  assert.equal(critical.status, 'critical');
  assert.equal(critical.readyForTraffic, false);
  assert.ok(critical.alerts.some((a) => a.code === 'BACKEND_UNHEALTHY'));
  assert.ok(critical.alerts.some((a) => a.code === 'DATABASE_READINESS_FAILED'));
  assert.ok(critical.alerts.some((a) => a.code === 'PAYMENT_RECOVERY_BACKLOG'));
  assert.ok(critical.alerts.some((a) => a.code === 'SUPERVISOR_RESTART_BUDGET_EXHAUSTED'));
});

test('PROD-11 monitoring readiness fails closed when invoked with missing health signals', () => {
  const empty = evaluateMonitoringReadiness();
  assert.equal(empty.status, 'critical');
  assert.equal(empty.readyForTraffic, false);
  assert.deepEqual(
    empty.alerts.map((a) => a.code),
    ['FRONTEND_UNHEALTHY', 'BACKEND_UNHEALTHY', 'DATABASE_READINESS_FAILED']
  );
});
