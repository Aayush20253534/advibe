# Advertiser support screenshots

Advertiser owners and managers can attach one optional PNG, JPEG or WebP screenshot of up to 20 MB when they open a ticket. Ask them to crop or redact passwords, OTPs and payment details before uploading. Tickets without a screenshot work even if private storage is disabled.

The upload goes straight to the existing private versioned creative storage. The API checks the exact byte count and decodes the still image before it can be attached to that business's ticket. Retrieving an attachment requires an active owner/manager membership or an admin session with MFA. Download links are authorized and issued for 60 seconds; ticket metadata never contains a storage URL.

Upload intents that are not attached expire after 30 minutes and can no longer be used in a ticket. Intent expiry is not physical deletion: this release does not schedule cleanup of abandoned staged provider objects. Review a provider-specific retention policy for the `support-screenshots/` prefix before removing any objects; issued ticket attachments use the same storage and must not be bulk-deleted by prefix. No provider flags are changed.
