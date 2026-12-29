// Public front-end config for the Acta dashboard.
// Both values are safe to expose in the browser.
//
//   API                 → the Acta backend base URL.
//   STRIPE_PAYMENT_LINK → optional. Paste a Stripe Payment Link to light up the
//                         Upgrade button; leave blank and it falls back to the
//                         pricing page.
//
// Login is Acta's own email-code auth (no third-party keys needed here).
window.ACTA_CONFIG = {
  API: "https://acta-ledger.onrender.com",
  STRIPE_PAYMENT_LINK: "",
};
