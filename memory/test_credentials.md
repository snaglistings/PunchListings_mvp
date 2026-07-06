# Test Credentials for Punchlistings

## Admin Account
- Email: admin@punchlistings.com
- Password: admin123
- Role: admin

## Pro Account (Seeded)
- Email: pro1@example.com
- Password: pro123
- Role: pro

## Client Account (Seeded)
- Email: client@example.com
- Password: client123
- Role: client

## Other Seeded Accounts
- Email: mod@punchlistings.com / admin123 (moderator)
- Email: subadmin@punchlistings.com / admin123 (subAdmin)

## Stripe Keys (Test)
- Public Key: pk_test_51TYmLlCVrpheyYuGfogpnsGGyJ3LT4VzaTkOEofatURyshbc8IHgFg5uy2MgaSyLuwRdW142HatC3QWq5KN4vnd0005n6MCkL7
- Secret Key: sk_test_51TYmLlCVrpheyYuGxptkSogyWQCL4wQqXaUNLEx2m6CmXUxypyPvTYSTF8OjDyVHHJHIJO0t11K8OKy397cPiCjx00RWPIfJ3M

## App URL
- https://runtime-inspector-2.preview.emergentagent.com

## Notes
- Seed: POST /api/seed (seeded with sample data)
- Migrate: POST /api/migrate (idempotent; auto-runs on cold start of /api/leads via lib/migrate-bootstrap.js)
- 15 seeded pro profiles, 12 service categories in 'punchlistings' MongoDB database
- DB: punchlistings (MongoDB local)
- Latest migration: 006_rename_automatch_skills_to_services (renames pro_profiles.autoMatch.skills → autoMatch.services)
