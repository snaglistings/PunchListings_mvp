# Test credentials

Do not store passwords, API keys, tokens, or environment-specific seed credentials in this repository. Obtain test credentials from the authorized environment secret store. Use isolated staging accounts and Stripe test mode only.

## Required incident follow-up

- Rotate all previously committed account passwords and Stripe secret keys; revoke old credentials and sessions.
- Review provider and application audit logs for unexpected use.
- Review seed and migration endpoints for access controls before exposing staging.
- Coordinate repository history cleanup with maintainers after rotation; removing this file's former contents does not remove historical copies.
- Enable secret scanning and push protection where available.
