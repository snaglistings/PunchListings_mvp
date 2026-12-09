"""Fail-closed staging controls for background scheduler and payment recovery."""


def staging_scheduler_authorized(env):
    """Require an explicit enablement and qualification decision in managed modes."""
    mode = env.get('APP_ENV')
    if mode == 'staging':
        return (
            env.get('STAGING_SCHEDULER_ENABLED') == 'true'
            and env.get('STAGING_SCHEDULER_QUALIFIED') == 'true'
        )
    if mode == 'production':
        return (
            env.get('PRODUCTION_SCHEDULER_ENABLED') == 'true'
            and env.get('PRODUCTION_SCHEDULER_QUALIFIED') == 'true'
        )
    if mode == 'isolated' or (
        not mode and env.get('CONFIRM_ISOLATED_STAGING') == 'true'
    ):
        return False
    return True


def payment_recovery_authorized(env):
    """Keep managed payment reconciliation off until separately qualified."""
    mode = env.get('APP_ENV')
    if mode == 'staging':
        return (
            env.get('STAGING_PAYMENT_RECOVERY_ENABLED') == 'true'
            and env.get('STAGING_PAYMENT_RECOVERY_QUALIFIED') == 'true'
        )
    if mode == 'production':
        return (
            env.get('PRODUCTION_PAYMENT_RECOVERY_ENABLED') == 'true'
            and env.get('PRODUCTION_PAYMENT_RECOVERY_QUALIFIED') == 'true'
        )
    if mode == 'isolated' or (
        not mode and env.get('CONFIRM_ISOLATED_STAGING') == 'true'
    ):
        return False
    return True


def configure_runtime_scheduler(
    scheduler_factory,
    spotlight_trigger,
    refresh_spotlight,
    recover_payments,
    env,
):
    """Register only jobs explicitly qualified for the selected environment."""
    if not staging_scheduler_authorized(env):
        return None

    scheduler = scheduler_factory(timezone='UTC')
    scheduler.add_job(
        refresh_spotlight,
        spotlight_trigger,
        id='weekly_spotlight',
        replace_existing=True,
        misfire_grace_time=3600,
    )
    if payment_recovery_authorized(env):
        scheduler.add_job(
            recover_payments,
            'interval',
            seconds=60,
            id='payment-recovery',
            max_instances=1,
            coalesce=True,
            replace_existing=True,
        )
    scheduler.start()
    return scheduler


async def run_payment_recovery(
    env,
    get_verified_database,
    reconcile_payments,
    reconcile_reversals,
    reconcile_reserved_checkouts,
    stripe_checkout_factory,
):
    """Run reconciliation only when staging has separate recovery approval."""
    if not payment_recovery_authorized(env):
        return False

    await reconcile_payments(await get_verified_database())
    await reconcile_reversals(await get_verified_database())

    key = env.get('STRIPE_API_KEY', '')
    if key.startswith(('sk_test_', 'sk_live_')) and env.get('STRIPE_WEBHOOK_SECRET'):
        provider = stripe_checkout_factory(api_key=key)
        await reconcile_reserved_checkouts(
            await get_verified_database(),
            provider.get_checkout_status,
            key.startswith('sk_live_'),
        )
    return True
