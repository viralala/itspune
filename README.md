# itspune.in — I T Solutions website

Static site in `site/` (plain HTML/CSS/JS, no build step), hosted on Vercel, with a Supabase backend for the device logger.

| What | Where |
|---|---|
| Live site | https://itspune.vercel.app (→ https://itspune.in once DNS is updated) |
| Vercel project | `viralalas-projects/itspune` |
| Supabase project | `itspune` (ref `gnpgdjpkxjakrxorunla`, Mumbai) |
| Pages | `/` home · `/track` customer tracking · `/logger` staff app · `/privacy` · `/terms` |

## Redeploy after editing
```
cd site
vercel deploy --prod --yes --scope viralalas-projects
```

## Domain DNS (set at cyberage.in)
| Type | Name | Value |
|---|---|---|
| A | `@` | `216.150.1.1` |
| CNAME | `www` | `596d1838ed3ab9e5.vercel-dns-016.com` |

Remove the old A record (`34.237.47.210`) and the old `www` CNAME (`itspune.brizy.site`).

## Device logger: how it works
1. Open `/logger`, choose **Create account**. The **first** account becomes the owner.
2. Owner adds other staff emails in the **Staff** tab; they then create accounts with those emails.
3. **New drop-off**: take photos → fill details → optionally attach a receipt → *Save & send on WhatsApp* (lot numbers ITS-10001, ITS-10002, …). WhatsApp opens with the message typed; tap Send. Receipts can also be added later from **Devices**, and the customer link works for one year.
4. **Devices**: update status (Received → Diagnosing → Repairing → Ready → Delivered). Marking *Ready* offers a WhatsApp message to the customer.
5. **Pickup**: enter lot number, compare with drop-off photos, collect balance, *Hand over & mark delivered*.
6. Customers check status at `/track` with lot number + last 4 digits of their phone.

## Data model (Supabase)
- `device_logs`: one row per drop-off; `lot_number` is auto-generated from sequence `lot_seq`.
- `device_events`: status history (written by trigger).
- `staff`: allow-list of emails (`owner` / `staff`). Row Level Security lets only staff read or write logs.
- Storage bucket `device-photos` (private; staff-only, served via signed URLs).
- `track_device(lot, phone_last4)`: the only public function; returns status info, never photos or the full phone number.
