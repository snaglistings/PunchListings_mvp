import asyncio
import logging
import sys
import unittest
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from staging_runtime_safety import (
    configure_runtime_scheduler,
    payment_recovery_authorized,
    run_payment_recovery,
    staging_scheduler_authorized,
)


class FakeScheduler:
    def __init__(self, **kwargs):
        self.options = kwargs
        self.jobs = []
        self.started = False

    def add_job(self, function, trigger, **kwargs):
        self.jobs.append((function, trigger, kwargs))

    def start(self):
        self.started = True


def configure(env):
    created = []

    def factory(**kwargs):
        scheduler = FakeScheduler(**kwargs)
        created.append(scheduler)
        return scheduler

    scheduler = configure_runtime_scheduler(
        factory,
        object(),
        lambda: None,
        lambda: None,
        env,
    )
    return scheduler, created


def test_staging_scheduler_is_disabled_when_flags_are_missing_or_incomplete():
    for env in (
        {'APP_ENV': 'staging'},
        {'APP_ENV': 'staging', 'STAGING_SCHEDULER_ENABLED': 'true'},
        {'APP_ENV': 'staging', 'STAGING_SCHEDULER_QUALIFIED': 'true'},
    ):
        scheduler, created = configure(env)
        assert scheduler is None
        assert created == []
        assert not staging_scheduler_authorized(env)


def test_isolated_scheduler_and_payment_recovery_are_disabled_by_default():
    for env in (
        {'APP_ENV': 'isolated'},
        {'CONFIRM_ISOLATED_STAGING': 'true'},
    ):
        scheduler, created = configure(env)
        assert scheduler is None
        assert created == []
        assert not staging_scheduler_authorized(env)
        assert not payment_recovery_authorized(env)


def test_explicit_staging_scheduler_qualification_registers_only_spotlight():
    env = {
        'APP_ENV': 'staging',
        'STAGING_SCHEDULER_ENABLED': 'true',
        'STAGING_SCHEDULER_QUALIFIED': 'true',
    }
    scheduler, created = configure(env)
    assert scheduler is created[0]
    assert scheduler.started is True
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight']
    assert not payment_recovery_authorized(env)


def test_payment_recovery_requires_separate_staging_authorization():
    env = {
        'APP_ENV': 'staging',
        'STAGING_SCHEDULER_ENABLED': 'true',
        'STAGING_SCHEDULER_QUALIFIED': 'true',
        'STAGING_PAYMENT_RECOVERY_ENABLED': 'true',
    }
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight']
    assert not payment_recovery_authorized(env)

    env['STAGING_PAYMENT_RECOVERY_QUALIFIED'] = 'true'
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight', 'payment-recovery']
    assert payment_recovery_authorized(env)


def test_production_scheduler_requires_explicit_enablement_and_qualification():
    scheduler, created = configure({'APP_ENV': 'production'})
    assert scheduler is None
    assert created == []

    env = {
        'APP_ENV': 'production',
        'PRODUCTION_SCHEDULER_ENABLED': 'true',
        'PRODUCTION_SCHEDULER_QUALIFIED': 'true',
    }
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight']
    assert not payment_recovery_authorized(env)

    env['PRODUCTION_PAYMENT_RECOVERY_ENABLED'] = 'true'
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight']
    assert not payment_recovery_authorized(env)

    env['PRODUCTION_PAYMENT_RECOVERY_QUALIFIED'] = 'true'
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight', 'payment-recovery']

    env = {
        'APP_ENV': 'production',
        'PRODUCTION_SCHEDULER_ENABLED': 'true',
        'PRODUCTION_SCHEDULER_QUALIFIED': 'true',
        'PRODUCTION_PAYMENT_RECOVERY_ENABLED': 'true',
        'PRODUCTION_PAYMENT_RECOVERY_QUALIFIED': 'true',
    }
    scheduler, _ = configure(env)
    assert [job[2]['id'] for job in scheduler.jobs] == ['weekly_spotlight', 'payment-recovery']
    assert scheduler.jobs[1][1] == 'interval'
    assert scheduler.jobs[1][2]['seconds'] == 60


def test_disabled_staging_payment_recovery_never_reads_database_or_calls_provider():
    called = []

    async def forbidden_database():
        called.append('database')
        raise AssertionError('database accessed')

    async def forbidden_reconcile(*args):
        called.append('reconcile')
        raise AssertionError('financial reconciliation executed')

    def forbidden_provider(**kwargs):
        called.append('provider')
        raise AssertionError('provider called')

    result = asyncio.run(run_payment_recovery(
        {'APP_ENV': 'staging', 'STRIPE_API_KEY': 'sk_test_fixture', 'STRIPE_WEBHOOK_SECRET': 'fixture'},
        forbidden_database,
        forbidden_reconcile,
        forbidden_reconcile,
        forbidden_reconcile,
        forbidden_provider,
    ))
    assert result is False
    assert called == []


class RuntimeSafetyRegressionTests(unittest.TestCase):
    def test_staging_scheduler_disabled_by_default(self):
        test_staging_scheduler_is_disabled_when_flags_are_missing_or_incomplete()
        test_isolated_scheduler_and_payment_recovery_are_disabled_by_default()

    def test_explicit_scheduler_authorization_and_separate_payment_gate(self):
        test_explicit_staging_scheduler_qualification_registers_only_spotlight()
        test_payment_recovery_requires_separate_staging_authorization()

    def test_production_scheduler_behavior_preserved(self):
        test_production_scheduler_requires_explicit_enablement_and_qualification()

    def test_staging_payment_recovery_has_no_side_effects_when_disabled(self):
        test_disabled_staging_payment_recovery_never_reads_database_or_calls_provider()


@pytest.mark.parametrize('app_env', ['staging', 'production'])
def test_managed_startup_failure_logs_only_exception_type(monkeypatch, caplog, app_env):
    import server

    async def fail_readiness():
        raise ValueError('private database host and credentials')

    monkeypatch.setenv('APP_ENV', app_env)
    monkeypatch.setattr(server, 'get_verified_mongo', fail_readiness)
    caplog.set_level(logging.ERROR)

    async def run_lifespan():
        async with server.app.router.lifespan_context(server.app):
            pass

    with pytest.raises(RuntimeError, match='Managed database readiness refused startup'):
        asyncio.run(run_lifespan())
    assert 'exception_type=ValueError' in caplog.text
    assert 'private database host and credentials' not in caplog.text


def test_local_database_initialization_failure_does_not_prevent_lifespan_startup(monkeypatch, caplog):
    import server

    lifecycle = []

    async def fail_database_initialization():
        raise ConnectionError('local database is unavailable')

    monkeypatch.setenv('APP_ENV', 'development')
    monkeypatch.setattr(server, 'get_verified_mongo', fail_database_initialization)
    monkeypatch.setattr(server, 'configure_runtime_scheduler', lambda *args: None)
    monkeypatch.setattr(server, 'scheduler', None)
    caplog.set_level(logging.WARNING)

    async def run_lifespan():
        async with server.app.router.lifespan_context(server.app):
            lifecycle.append('started')

    asyncio.run(run_lifespan())

    assert lifecycle == ['started']
    assert 'Disposable/local database initialization unavailable' in caplog.text


def test_app_lifespan_starts_and_shuts_down_scheduler(monkeypatch):
    import server

    lifecycle = []

    async def startup():
        lifecycle.append('startup')

    class Scheduler:
        def shutdown(self, wait):
            assert wait is False
            lifecycle.append('shutdown')

    monkeypatch.setattr(server, '_startup_indexes_and_cron', startup)
    monkeypatch.setattr(server, 'scheduler', Scheduler())

    async def run_lifespan():
        async with server.app.router.lifespan_context(server.app):
            assert lifecycle == ['startup']

    asyncio.run(run_lifespan())
    assert lifecycle == ['startup', 'shutdown']
