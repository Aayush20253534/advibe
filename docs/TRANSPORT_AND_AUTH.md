# BlinkMyAd transport and authentication

## Browsers already use same-origin sessions

Browsers use `https://www.blinkmyad.com/api/backend/…`; Next.js on Vercel relays approved requests server-to-server to Render. In production the API issues `__Host-advibe_session`: Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain. Do not expand the cookie to subdomains, store session tokens in local storage, or point browser code directly at the backend. Keep the origin/CSRF checks and Admin MFA. A backend domain is optional branding, not an authentication upgrade.

## Optional branded origin

1. Check that the Render workspace includes another custom domain; add `api.blinkmyad.com` to the existing advibe service.
2. In DNS, set only the `api` CNAME to the target Render displays. Leave root, www and mail DNS untouched. Verify in Render and wait for its HTTPS certificate.
3. Verify the new origin at `/api/v1/health` and `/api/v1/ready` before any cutover.
4. Set server-only `ADVIBE_BACKEND_ORIGIN=https://api.blinkmyad.com` on Vercel Production and redeploy. Keep production `AUTH_WEB_ORIGIN` and `CORS_ORIGINS` anchored to `https://www.blinkmyad.com`. Leave the old Render endpoint enabled for rollback.
5. Check the public site's `/api/ready`, then verify sign-in, session restoration, sign-out and Admin MFA. Restore the previous frontend origin and redeploy if a check fails.

[Render domain setup](https://render.com/docs/custom-domains)

## Check public TLS before launch

Run `node scripts/public-transport-audit.mjs` with an up-to-date Node 24 from a network with direct access to the public website, branded API, and Render fallback endpoints, or run **BlinkMyAd public TLS review** manually in GitHub Actions. This uses only normal TLS handshakes, no credentials or application requests. Hybrid key exchange results are per host and time, not a warranty about TLS negotiated from Vercel to Render or any private database connection. If hybrid negotiation fails, the script reports the reason and tries ordinary verified TLS; a network or validation error is inconclusive. Use an uninspected network to avoid reading a corporate proxy certificate. Review the served issuer chain, not only the end certificate.

Vercel reports hybrid `X25519MLKEM768` on its edge by default and an automatic transition to P-384 certificates at renewal. Key exchange and certificate signature are separate: P-384 remains classical. Render manages certificates, so confirm service-specific support before considering any domain cutover or certificate replacement. No DNS, provider, cookie or runtime configuration is changed by this workflow.

- [Vercel post-quantum guidance](https://vercel.com/blog/vercels-response-to-the-nsa-guidance-on-post-quantum-cryptography)
- [Render TLS management](https://render.com/docs/tls)
- [Google Trust Services P-256 intermediate notice](https://developers.google.com/public-key-infrastructure/updates/december2026-ecdsa-intermediate-revocation)
