# BlinkMyAd portal performance
The browser reuses published geographic and format catalogs for up to 20 seconds and joins overlapping requests. Advertiser slot catalogue calls are only coalesced while in flight, within a verified browser session. The current business list is not fetched again for rapid tab switches, but the session, account role and KYC status are still checked. Logout clears in-memory data and goes to the public homepage only after the logout request succeeds.

The backend caches only a small allowlist of published geographic catalog responses (pilot city, cities, zones and unfiltered location pages). Private data, search and live availability, BMA balances, checkout, approval state and mutations are not cached. Geo admin changes invalidate the catalog. Redis errors are treated as cache misses; a bounded process-local cache is available without Redis. Postgres remains the source of truth.

## Enable Upstash
Add the two server-only environment variables on the **advibe backend service in Render** (not Vercel or a client environment):

- `UPSTASH_REDIS_REST_URL`: HTTPS REST URL from the project's Upstash Redis database.
- `UPSTASH_REDIS_REST_TOKEN`: its REST token with read/write access for the cache. A read-only token cannot populate or invalidate entries.

Use the Render Environment page and redeploy the backend after saving. Do not paste the token into chat, source control, or a `NEXT_PUBLIC_*` variable. No database migration is needed.
