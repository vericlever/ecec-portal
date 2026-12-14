// The one place the app's public address is worked out, for every link that
// goes out in an email or is shown to copy (invites, password resets, signing
// notices, weekly summaries, the parent portal link). Set NEXT_PUBLIC_SITE_URL
// in Vercel; the fallback is the production domain, never the old
// vericlever.site address.
export const DEFAULT_SITE_URL = "https://www.vericlever.com.au";

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
}
