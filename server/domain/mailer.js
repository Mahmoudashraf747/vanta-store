import { smtpConfigured } from '../config.js';

// Email is only used when a real delivery path is configured. This build does not include
// an SMTP sender, so the default state is "not configured" and nothing is claimed as sent.
// Tests inject a capture mailer through createMailer(cfg, override).
export function createMailer(cfg, override = null) {
  if (override) return override;
  const configured = false;
  const status = smtpConfigured(cfg) ? 'smtp_not_implemented' : 'not_configured';
  return {
    configured,
    status,
    async send() {
      return { sent: false, reason: status };
    },
  };
}
