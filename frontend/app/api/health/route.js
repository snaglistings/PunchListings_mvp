import { json } from '@/lib/api-helpers';
export const GET = () => json({ ok: true, name: 'Punchlistings API', version: '2.0' });
