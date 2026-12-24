# itspune.in — I T Solutions website

Static site in `site/` (plain HTML/CSS/JS, no build step), hosted on Vercel, with a device logger that stores data in the browser.

| What | Where |
|---|---|
| Live site | https://itspune.vercel.app (→ https://itspune.in once DNS is updated) |
| Vercel project | `viralalas-projects/itspune` |
| Supabase project (used only by `/track`) | `itspune` (ref `gnpgdjpkxjakrxorunla`, Mumbai) |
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
`/logger` is the shop's Service Inward Entry app (`logger.html`, `assets/js/logger.js`, `assets/css/logger.css`). It has no login and no server.

1. **New Entry**: customer + one or more machines, then *Save & Send on WhatsApp* or *Save Only*. Job numbers run ITS-0001, ITS-0002, …
2. **Entries**: search, filter by status, resend, edit, delete.
3. **Contacts**: import a `.vcf` / `.csv` file for customer autofill.

WhatsApp opens the customer's chat with the receipt typed: the app (`whatsapp://`) on phones, WhatsApp Web on computers.

### Data
Everything is in the browser's localStorage (`its_entries`, `its_contacts`, `its_counter`). It is separate for each device, browser and web address, does not sync, and is lost if browser data is cleared.

`/track` still reads the older Supabase database, so it does **not** show entries made in this logger. The previous Supabase logger is kept in `../old-logger-backup/`.
