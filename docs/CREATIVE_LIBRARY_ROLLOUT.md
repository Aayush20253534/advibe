# Creative Library operations

Advertisers upload PNG, JPEG or MP4 privately and can resume a recent unsubmitted upload in Creative Library. A submitted Bike Bag asset becomes reusable only after admin approval. When opening a campaign from the library, format, business and the measured video duration still apply. Library items are not Studio print artwork.

## Required production scanner

The public API and private object storage alone cannot process creative uploads. Run one isolated instance of the worker with current ClamAV signatures, FFmpeg and ffprobe. Do not set `CREATIVE_WORKER_ENABLED` on the public API or mark an asset ready manually.

1. Build the provided container with `docker build -f backend/ops/creative-worker/Dockerfile backend`; run it as a private background service without a public ingress. Start with at least 2 GiB of available memory and measure real usage. Persist the writable `/var/lib/creative-signatures` directory across deploys where possible; do not run multiple FreshClam instances on the same signature directory. The image uses a non-root user.
2. Install the approved database and private storage configuration through the hosting provider's secret settings. Provide `NODE_ENV=production`, `CREATIVE_WORKER_ENABLED=true`, and `CLOUD_STORAGE_ENABLED=true`. See the backend env template for the selected storage provider; use an appropriately limited database role and storage credentials. The worker has no public endpoint. Allow outbound access only to required Postgres, private storage and antivirus update servers where possible.
3. Confirm signature refresh and scanner readiness, then upload a synthetic creative from a designated test advertiser. Verify upload → ready → submit for review → admin approval → reuse in Create Campaign with a compatible duration. Confirm that deliberately invalid media remains blocked using isolated test data, not an existing advertiser asset. No campaign, payment or device entry is involved. If activating an existing queue, review its age and ownership and honor normal retention policies. Do not expose raw files, original filenames or provider links in deployment logs.

The worker leaves queued uploads untouched when signature refresh/preflight fails. Track old UPLOADED or PROCESSING assets and investigate rather than making them ready or removing them automatically. The scanner and production storage verification are separate from GitHub CI, which uses disposable data.
