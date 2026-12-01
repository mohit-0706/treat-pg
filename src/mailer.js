'use strict';

// Default mailer prints emails to the console (fine for development).
// Set SMTP_URL (e.g. smtps://user:pass@smtp.example.com) to send real email.
function createMailer(cfg) {
  if (cfg.smtpUrl) {
    const transport = require('nodemailer').createTransport(cfg.smtpUrl);
    return { async send({ to, subject, text }) { await transport.sendMail({ from: cfg.mailFrom, to, subject, text }); } };
  }
  return {
    async send({ to, subject, text }) {
      console.log(`\n--- email to ${to} ---\n${subject}\n\n${text}\n---------------------------\n`);
    },
  };
}

module.exports = { createMailer };
