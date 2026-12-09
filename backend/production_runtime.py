"""Production runtime configuration validation and strict CORS resolution."""
from urllib.parse import urlsplit


def _valid_https_origin(origin: str) -> bool:
    if not origin or '*' in origin:
        return False
    try:
        parsed = urlsplit(origin)
        port = parsed.port
    except ValueError:
        return False
    return (
        parsed.scheme == 'https'
        and bool(parsed.hostname)
        and bool(parsed.netloc)
        and origin == f'https://{parsed.netloc}'
        and not parsed.username
        and not parsed.password
        and parsed.path == ''
        and not parsed.query
        and not parsed.fragment
        and (port is None or 1 <= port <= 65535)
    )


def resolve_cors_config(env) -> tuple[list[str], bool]:
    """Enforce explicit HTTPS origins in production while preserving dev/staging behavior."""
    raw = env.get('CORS_ORIGINS', '*')
    origins = [item.strip() for item in raw.split(',') if item.strip()]
    if env.get('APP_ENV') == 'production':
        if not origins or any(not _valid_https_origin(o) for o in origins):
            raise RuntimeError('Production CORS_ORIGINS must list explicit https:// origins without wildcards')
        return origins, True
    if not origins:
        origins = ['*']
    return origins, '*' not in origins


def validate_production_runtime_config(env) -> dict:
    """Validate mandatory production startup settings without exposing secret values."""
    if env.get('APP_ENV') != 'production':
        raise RuntimeError('validate_production_runtime_config requires APP_ENV=production')
    errors = []
    if env.get('PUNCHLISTINGS_START_MODE') != 'production':
        errors.append('PUNCHLISTINGS_START_MODE must be production')
    if env.get('NODE_ENV') != 'production':
        errors.append('NODE_ENV must be production')
    jwt_secret = env.get('JWT_SECRET', '')
    if not isinstance(jwt_secret, str) or len(jwt_secret.strip()) < 32:
        errors.append('JWT_SECRET must be at least 32 characters')
    app_origin = (env.get('APP_ORIGIN') or '').strip()
    if not _valid_https_origin(app_origin):
        errors.append('APP_ORIGIN must be an explicit https:// origin without a path')
    try:
        origins, _ = resolve_cors_config(env)
    except RuntimeError as exc:
        errors.append(str(exc))
        origins = []
    if errors:
        raise RuntimeError('; '.join(errors))
    return {
        'mode': 'production',
        'startMode': 'production',
        'corsOriginsCount': len(origins),
        'appOrigin': app_origin,
        'emailProviderEnabled': env.get('EMAIL_PROVIDER_ENABLED') == 'true',
        'groqEnabled': env.get('GROQ_ENABLED') == 'true' and env.get('GROQ_LIVE_APPROVED') == 'true',
        'smsLiveApproved': env.get('TWILIO_MODE') == 'live' and env.get('SMS_LIVE_APPROVED') == 'true',
        'schedulerAuthorized': (
            env.get('PRODUCTION_SCHEDULER_ENABLED') == 'true'
            and env.get('PRODUCTION_SCHEDULER_QUALIFIED') == 'true'
        ),
        'paymentRecoveryAuthorized': (
            env.get('PRODUCTION_PAYMENT_RECOVERY_ENABLED') == 'true'
            and env.get('PRODUCTION_PAYMENT_RECOVERY_QUALIFIED') == 'true'
        ),
    }
