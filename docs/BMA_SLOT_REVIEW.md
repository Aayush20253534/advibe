# BlinkMyAd: BMA reservation and admin review

Slot checkout reserves the advertiser's **existing promotional BMA**. It does not create a test wallet, touch rupee funds, permanently consume credits, reserve a physical screen, or start playback. It is offered to eligible advertisers for their business; no pilot account allowlist is necessary.

1. Advertiser saves a Bike Bag slot draft, then opens its checkout.
2. The server uses the saved campaign revision, exact slot estimate, current area rate and verified creative metadata. The advertiser confirms against the displayed amount before the server reserves credits.
3. Admin opens **Approvals → BMA slot review**. Approving a request puts it in **Approved · awaiting screens**. Declining releases the reserved BMA. An advertiser can also cancel. Outstanding holds expire automatically within 24 hours or earlier if the plan or credit expires.
4. Holds allocate from the actual BMA grant sources. Releasing a hold makes still-valid original credits available; expired credits are not revived. Real cash and operating token balances are unchanged.
5. Under **Screens and devices → Planned Bike Bag screens**, Admin can add expected screen inventory before driver pairing is available. These never appear as paired hardware and cannot receive media. Checkout plainly says that the price is based on planned coverage when no physical screen is available.

**Not yet enabled:** permanent BMA capture, shared-slot capacity reservation, signed on-device scheduling and verified running status. Those must be implemented together; admin review by itself must never cause a permanent debit or report that an ad is running.
