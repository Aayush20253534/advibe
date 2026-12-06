# Cloudinary storage candidate
New uploads may use Cloudinary for both KYC and creative media. Existing S3 object keys remain S3 references; no automatic migration or deletion. Verify private authenticated raw uploads, time-limited downloads, exact bytes, immutable ID/version, malware scanning, no backups, retention deletion and plan limits with synthetic files before enabling.
Backend environment (never NEXT_PUBLIC):
- CLOUD_STORAGE_PROVIDER=cloudinary
- CLOUDINARY_CLOUD_NAME
- CLOUDINARY_API_KEY
- CLOUDINARY_API_SECRET
- CLOUDINARY_PRIVATE_STORAGE_APPROVED=true only after the above review
- CLOUD_STORAGE_ENABLED=true only after validation
- ADVERTISER_TERMS_TEXT, ADVERTISER_PRIVACY_TEXT, KYC_RETENTION_DAYS, KYC_SCAN_SECRET: approved policy and scanner.
- ADVERTISER_KYC_VERIFICATION_ENABLED=false remains upload-only, not identity verification.
The Cloudinary signature lasts up to an hour; application completion remains five minutes. Provider limits must be configured for abuse prevention. Signed parameters use authenticated raw, overwrite=false and backup=false; keep Cloudinary environment access tightly controlled. Existing KYC scanner must read the exact authenticated object and post the existing signed verdict with its stored version ID. Cloudinary credentials do not perform malware scanning. Do not enable live KYC before scanner, compliance and retention verification. Raw MP4 delivery and private download must be tested before hardware playback. No unsigned upload presets.

Temporary receipt-only mode: set ADVERTISER_KYC_VERIFICATION_ENABLED=false and ADVERTISER_KYC_SAFETY_CHECK_ENABLED=false to permit submission of received private files without malware scanning. Default is true. Files stay UPLOADED (not SCAN_CLEAN), admin downloads still require clean scans, and audit records identify unscanned evidence. Already-rejected/incomplete files are not accepted. Policy digest changes and consent must be renewed. Scanner webhook still requires a strong secret. Re-enable before real customer onboarding; re-enabling does not revoke accounts already approved under receipt-only policy. No live configuration changes performed.
