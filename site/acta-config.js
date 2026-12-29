// Public front-end config for the Acta dashboard.
// Every value here is safe to expose in the browser — the Supabase anon key is
// designed to be public, and the API only trusts a verified session token.
//
// Fill SUPABASE_URL and SUPABASE_ANON_KEY from:
//   Supabase dashboard → Project Settings → API  (URL + "anon public" key)
//
// STRIPE_PAYMENT_LINK is optional: paste a Stripe Payment Link to light up the
// Upgrade button. Leave it blank and Upgrade falls back to the pricing page.
window.ACTA_CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-ANON-PUBLIC-KEY",
  API: "https://acta-ledger.onrender.com",
  STRIPE_PAYMENT_LINK: "",
};
