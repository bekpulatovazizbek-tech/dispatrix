# Dispatrix

**Intelligent Logistics Management.** A free-first logistics workspace for dispatch teams, starting with Kazakhstan, Uzbekistan, and Central Asia.

**Live:** https://dispatrix.vercel.app

Features: orders, drivers, fleet, trip statuses (assigned → loading → in transit → border/customs → delivered), route cost calculator, documents, notifications, analytics. Built with Next.js 16, React 19, TypeScript and Supabase (Auth, PostgreSQL with company-scoped Row Level Security, Storage).

Author: Azizbek Bekpulatov

## Run the demo for free

Requirements: Node.js and npm. In PowerShell, from this project directory:

```powershell
npm.cmd install
npm.cmd run dev
```

Open `http://localhost:3000`. Without Supabase environment variables, the app runs with clearly marked sample data and saves demo changes in this browser only. Do not put real customer, driver, or transport documents in demo mode.

## Enable shared accounts and company data

The app includes Supabase Auth, a PostgreSQL migration, company-scoped RLS, private document storage, and database-generated notifications. To use them, create a Supabase project, copy its Project URL and publishable key from Project Settings → API into a new `.env.local` file:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Keep `.env.local` private and never use a service-role key in the browser. Then, in PowerShell:

```powershell
npx.cmd supabase login
npx.cmd supabase link --project-ref YOUR_PROJECT_REF
npx.cmd supabase db push
npm.cmd run dev
```

Replace `YOUR_PROJECT_REF` with the reference shown in your Supabase project URL. In Supabase Authentication → URL Configuration, set the local Site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to the allowed redirect URLs. Restart the Next.js server after creating or changing `.env.local`.

The shared workflow supports email sign-in/sign-up, creating a company, reading company orders/resources, creating orders, assigning available drivers and trucks, changing trip lifecycle status, storing cost estimates, uploading private documents, and reading/marking database notifications. Driver and truck records can also be added from their respective screens. If no company membership exists after sign-up, the app opens company setup.

Supabase currently lists a $0 Free plan, with limits including 500 MB database, 1 GB file storage, and projects pausing after a week of inactivity. That is suitable for learning and a small pilot, not a production reliability promise; review current limits before inviting customers. See [Supabase pricing](https://supabase.com/pricing).

## Build

```powershell
npm.cmd run build
```

## Current MVP boundaries

The local map is an interactive schematic: routes connect known city labels and clicking a route opens its order, but the lines and vehicle marker do not represent geographic coordinates. No traffic-aware truck routing is connected. The routing-cost screen uses a public OSRM demonstration endpoint for road distance and requires the user to enter fuel and carrier/toll prices. Database activity events appear in trip history, while real map tracking, driver-facing workflows, customer invitations, editing existing records, exports, and notification delivery channels are future work. See [the product roadmap](docs/PRODUCT-ROADMAP.md).
