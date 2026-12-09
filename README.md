This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## Revenue refresh and Casso recovery

The Finance tab refreshes every 30 seconds while visible and immediately when the
browser returns to the tab. Screen-fetch time is separate from Casso's last
verified synchronization and latest received transaction time.

The server accepts Casso webhooks at `/api/casso/webhook`. The existing
`CASSO_WEBHOOK_SECRET` remains the webhook credential. For API recovery, configure
`CASSO_APP_ID` and `CASSO_APP_SECRET` from Casso Open Platform, with the
`flow:transaction:read` scope for the correct business. These credentials are
server-only and must not use a `NEXT_PUBLIC_` prefix. A still-valid legacy
`CASSO_API_KEY` is supported when neither V3 variable is configured.

On production startup, the server begins a reconciliation and checks again five
minutes after each run finishes. It scans the last 30 days on the first run and
every 24 hours; intermediate runs overlap the last verified date by two days.
After an outage, it reaches back to the last verified date, up to 365 days. It
uses pages of 100, spaces provider requests by at least 31 seconds, and stores
progress in PostgreSQL. The schedule does not depend on an open browser. If the
process restarts mid-run, it replays the incomplete period safely by provider ID.

`GET /api/casso/status` reports progress, source errors, the latest valid AEP
transaction, and the last fully verified date range. An accepted sync request at
`POST /api/casso/sync` (legacy GET also supported) returns **202 queued**, not a
success claim. Optional `fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD` requests a bounded
recovery range. `saved` counts inserted **or updated** unique income records;
it is not the number of newly recovered transactions. Only a complete page scan
whose accepted transaction IDs and financial fields match PostgreSQL advances
`lastSuccessAt`. Incoming malformed records keep the run incomplete. Outgoing
records are counted as ignored because this import feeds income reporting.

AEP classification keeps the existing incoming amounts: 65,000, 165,000, 270,000,
and 420,000 VND. The source monthly aggregate and Casso daily/hourly reports use
different data sources; their totals alone cannot establish full reconciliation.
Date-only historical records remain date-only; recovery time is never substituted
for bank transaction time.

If Casso has paused the webhook during downtime, resume/replay its integration in
Casso after restoring the receiver. The app cannot resume the provider's webhook
configuration with transaction-read access alone.

Validation: `npm test` (Node 22.18+ or Node 24), `npx tsc --noEmit`, `npm run build`.
Use `CASSO_SYNC_DISABLED=true` only when deliberately disabling background recovery.
