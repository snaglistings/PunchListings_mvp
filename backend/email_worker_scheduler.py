"""Reliable authenticated scheduler for all eight Next.js internal email workers."""
import httpx

EMAIL_WORKER_PATHS = (
    '/api/internal/account-email-worker',
    '/api/internal/communication-email-worker',
    '/api/internal/dispute-email-worker',
    '/api/internal/job-posted-worker',
    '/api/internal/lead-email-worker',
    '/api/internal/lifecycle-email-worker',
    '/api/internal/payment-receipt-worker',
    '/api/internal/quote-email-worker',
)


def email_worker_scheduler_authorized(env) -> bool:
    """Fail-closed authorization for periodic authenticated worker dispatch.

    Never activates in staging. Requires explicit opt-in, enabled email provider,
    a separate qualification flag, and a >=32-char EMAIL_SCHEDULER_SECRET in
    production (or explicit mock-transport test mode in isolated/development tests).
    """
    if env.get('APP_ENV') == 'staging':
        return False
    secret = env.get('EMAIL_SCHEDULER_SECRET', '')
    if not isinstance(secret, str) or len(secret.strip()) < 32:
        return False
    if env.get('EMAIL_WORKER_SCHEDULER_ENABLED') != 'true':
        return False
    if env.get('EMAIL_WORKER_SCHEDULER_QUALIFIED') != 'true':
        return False
    if env.get('EMAIL_PROVIDER_ENABLED') != 'true':
        return False
    if env.get('APP_ENV') == 'production':
        return True
    return env.get('EMAIL_WORKER_SCHEDULER_TEST_MODE') == 'mock-transport'


async def dispatch_email_workers(
    env,
    *,
    base_url: str = 'http://127.0.0.1:5000',
    transport=None,
    timeout: float = 15.0,
) -> dict:
    """Invoke each of the eight internal email workers once per tick.

    Per-worker failures are isolated and never retried within the same tick so
    durable outbox lease/uncertain-delivery guarantees are preserved.
    """
    if not email_worker_scheduler_authorized(env):
        return {
            'authorized': False,
            'attempted': 0,
            'succeeded': 0,
            'disabled': 0,
            'failed': 0,
            'results': [],
        }

    secret = env['EMAIL_SCHEDULER_SECRET'].strip()
    root = base_url.rstrip('/')
    results = []
    succeeded = 0
    disabled = 0
    failed = 0

    async with httpx.AsyncClient(
        transport=transport,
        timeout=timeout,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        for path in EMAIL_WORKER_PATHS:
            url = f'{root}{path}'
            try:
                res = await client.post(url, headers={'Authorization': f'Bearer {secret}'})
                payload = {}
                try:
                    payload = res.json()
                except Exception:
                    payload = {}
                if res.status_code == 200:
                    if payload.get('disabled') is True:
                        disabled += 1
                        results.append({'worker': path, 'status': 'disabled', 'httpStatus': 200})
                    else:
                        succeeded += 1
                        results.append({
                            'worker': path,
                            'status': 'ok',
                            'httpStatus': 200,
                            'recorded': int(payload.get('recorded', 0) or 0),
                            'processed': int(payload.get('processed', 0) or 0),
                        })
                else:
                    failed += 1
                    results.append({'worker': path, 'status': 'error', 'httpStatus': res.status_code})
            except Exception as exc:
                failed += 1
                results.append({'worker': path, 'status': 'uncertain_transport_error', 'errorType': type(exc).__name__})

    return {
        'authorized': True,
        'attempted': len(EMAIL_WORKER_PATHS),
        'succeeded': succeeded,
        'disabled': disabled,
        'failed': failed,
        'results': results,
    }
