# itspune.in — I T Solutions website

Static site in `site/` (plain HTML/CSS/JS, no build step), hosted on Vercel, with Supabase storing the logger data.

| What | Where |
|---|---|
| Live site | https://itspune.vercel.app (→ https://itspune.in once DNS is updated) |
| Vercel project | `viralalas-projects/itspune` |
| Supabase project | `itspune` (ref `dthoeidargaygldyzqco`, Mumbai) |
| Pages | `/` home · `/track` customer tracking · `/logger` staff app · `/privacy` · `/terms` |

## Redeploy after editing
Commit and push to `master`; Vercel publishes it automatically.

## Domain DNS (set at cyberage.in)
| Type | Name | Value |
|---|---|---|
| A | `@` | `216.150.1.1` |
| CNAME | `www` | `596d1838ed3ab9e5.vercel-dns-016.com` |

Remove the old A record (`34.237.47.210`) and the old `www` CNAME (`itspune.brizy.site`).

## Device logger: how it works
`/logger` is the shop's Service Inward Entry app (`logger.html`, `assets/js/logger.js`, `assets/css/logger.css`). Staff sign in with the shop login (Supabase dashboard → Authentication → Users).

Five pages, chosen from the drop-down menu at the top (Sign out is there too). Choices and actions are drop-down menus and cards open for details, so there is little scrolling. Menus are `<details class="menu">` with real buttons inside, because browsers open WhatsApp, the camera and contacts only on a real tap:

1. **New**: customer + one or more machines, then *Save & Send on WhatsApp* or *Save Only*. Common problems per device are in `assets/js/problems.js`. *Find old customer* searches saved customers and contacts; on Android Chrome it can also open the phone's contact list, which other browsers do not allow. *Take Photo* / *Choose Photo* reads the machine label, including the other text on it (`assets/js/nameplate.js`, Tesseract for text and ZXing for barcodes, on the device; photos are not uploaded or stored). Job numbers run ITS-0001, ITS-0002, …
2. **Status**: the status log. One card per machine with its current status, the date of each change, and drop-down menus to change it and for other actions. Changing a status offers *Save Only* first, then *Save & Send on WhatsApp* with a ready-made message. *Estimate Cost* asks for the diagnosis, the estimate item by item (added up automatically) and days to repair; tap it again to revise them. The WhatsApp status message is short: job no., date, machine, serial no., diagnosis, estimate with its breakup, and status. The link to `/track` goes only with the inward receipt. *Add Payment* (also on Entries) records UPI, Cash, Bank or Credit (pay later), amount, discount and date for the whole job, and shows the balance. *Delivered* asks for an optional photo and the receiver's signature, then makes a signed receipt picture (`assets/js/delivery.js`).
3. **Entries**: search, filter by status, resend, edit, delete.
4. **Reports**: machines grouped by client, date, serial number, make, type or status, filtered by dates, client, serial number, status and type, downloaded as PDF or Excel (`assets/js/reports.js`).
5. **Contacts**: import a `.vcf` / `.csv` file for customer autofill; every number of a person is kept as its own row.

WhatsApp opens the customer's chat with the receipt typed: the app (`whatsapp://`) on phones, WhatsApp Web on computers.

### Data (Supabase)
- `entries`: one row per job; `job_no` is assigned by the database. `machines` is a JSON list; each machine keeps its status history in `log` (`[{status, at}]`, plus `estimate` in rupees with its breakup in `parts` (`[{item, amount}]`), the diagnosis in `note` and repair time in `days`, or `delivery` id).
- `entries.payments`: JSON list of `{id, mode, amount, discount, date}` for the job. Added with `alter table public.entries add column if not exists payments jsonb not null default '[]'::jsonb check (jsonb_typeof(payments) = 'array');`
- `contacts`: imported contacts, one per mobile number.
- `deliveries`: signed receipts (signature, photo, job as signed), linked from the machine's `log`. Staff only; deleted with the entry.
- `staff`: emails allowed to use the logger. The first confirmed account to sign in becomes the owner; add others here.
- Row Level Security lets only `staff` read or write. `track_device(lot, phone_last4)` is the only public function.
- Entries saved in a browser by the earlier version are moved online at the first sign-in on that browser.
