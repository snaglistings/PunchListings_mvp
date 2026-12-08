export function normalizeDisputeInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const { clientId, proId, leadId, subject, description } = body;
  if (![clientId, proId, leadId].every(value =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= 128
  )) return null;

  if (typeof subject !== 'string' || typeof description !== 'string') return null;
  const normalizedSubject = subject.trim();
  const normalizedDescription = description.trim();
  if (!normalizedSubject || normalizedSubject.length > 200) return null;
  if (!normalizedDescription || normalizedDescription.length > 5000) return null;

  return {
    clientId: clientId.trim(),
    proId: proId.trim(),
    leadId: leadId.trim(),
    subject: normalizedSubject,
    description: normalizedDescription,
  };
}
