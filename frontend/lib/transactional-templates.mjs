// Transactional templates rendered server-side; no provider template provisioning required.
export const templates = Object.freeze({
  "password-reset": {
    "subject": "Reset your PunchListings password",
    "message": "Use the secure link below to reset your password. It expires in 60 minutes.",
    "action": "Reset password"
  },
  "email-verification": {
    "subject": "Verify your email address",
    "message": "Confirm your email address to verify your account.",
    "action": "Verify email"
  },
  "welcome-homeowner": {
    "subject": "Welcome to PunchListings",
    "message": "Find local professionals for your next project.",
    "action": "Get started"
  },
  "welcome-pro": {
    "subject": "Welcome to PunchListings Pro",
    "message": "Set up your professional profile to get started.",
    "action": "View profile"
  },
  "pro-approved": {
    "subject": "Your professional account is approved",
    "message": "Your professional account has been approved.",
    "action": "View account"
  },
  "new-job-alert": {
    "subject": "New job opportunity near you",
    "message": "A new job opportunity is available.",
    "action": "View job"
  },
  "job-match": {
    "subject": "We found a job that matches your skills",
    "message": "A job matches your profile.",
    "action": "View match"
  },
  "job-posted": {
    "subject": "Your job has been posted",
    "message": "Your job listing has been created.",
    "action": "View job"
  },
  "quote-received": {
    "subject": "You've received a new quote",
    "message": "A professional has submitted a quote.",
    "action": "View quote"
  },
  "quote-accepted": {
    "subject": "Your quote has been accepted",
    "message": "Your quote has been accepted.",
    "action": "View quote"
  },
  "appointment-confirmed": {
    "subject": "Your appointment is confirmed",
    "message": "Your appointment has been confirmed.",
    "action": "View appointment"
  },
  "appointment-reminder": {
    "subject": "Upcoming appointment reminder",
    "message": "You have an upcoming appointment.",
    "action": "View appointment"
  },
  "new-message": {
    "subject": "You have a new message",
    "message": "You have a new message in PunchListings.",
    "action": "View message"
  },
  "job-hired": {"subject":"Your job has been accepted","message":"A professional has been selected for a project. Review your dashboard.","action":"View job"},
  "job-cancelled": {"subject":"A job has been cancelled","message":"A project has been cancelled. Review your dashboard.","action":"View job"},
  "job-completed": {
    "subject": "Your project is complete",
    "message": "Your project has been marked complete.",
    "action": "View project"
  },
  "review-request": {
    "subject": "How was your experience?",
    "message": "Share your experience with your completed project.",
    "action": "Leave review"
  },
  "credit-purchase": {
    "subject": "Your credit purchase receipt",
    "message": "Your credit purchase has been confirmed.",
    "action": "View receipt"
  },
  "low-credit-balance": {
    "subject": "Your credit balance is running low",
    "message": "Review your remaining credits.",
    "action": "View credits"
  },
  "login-lockout": {"subject":"PunchListings sign-in temporarily locked","message":"Repeated unsuccessful sign-in attempts triggered a temporary lockout. Review your account security and reset your password if needed.","action":"Review account security"},
  "security-alert": {
    "subject": "Important account security alert",
    "message": "Review recent security activity on your account.",
    "action": "View account"
  },
  "dispute-opened": {
    "subject": "A dispute has been opened",
    "message": "A dispute has been opened on your project.",
    "action": "View dispute"
  },
  "dispute-resolved": {
    "subject": "Your dispute has been resolved",
    "message": "Your dispute has been resolved.",
    "action": "View dispute"
  }
});
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function renderTemplate(name, { firstName = 'there', path } = {}, origin) {
  if (!Object.hasOwn(templates,name)) throw new Error('Unknown email template');
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('HTTPS application origin required');
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) throw new Error('Local action path required');
  const url = new URL(path,base);
  if (url.origin !== base.origin) throw new Error('Invalid action origin');
  const {subject,message,action} = templates[name];
  const greeting = 'Hi ' + String(firstName).slice(0,100) + ',';
  return {subject, text: [greeting,message,action+': '+url.href,'The PunchListings Team'].join('\n\n'),
    html: '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#040833"><h1 style="background:#040833;color:white;padding:24px">PunchListings</h1><h2>'+escapeHtml(subject)+'</h2><p>'+escapeHtml(greeting)+'</p><p>'+escapeHtml(message)+'</p><p><a style="background:#0d25c7;color:white;padding:12px;display:inline-block" href="'+escapeHtml(url.href)+'">'+escapeHtml(action)+'</a></p><p>The PunchListings Team</p></div>'};
}
