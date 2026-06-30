# 🚗 The Saints Shine — Car Wash Booking Site

Booking site for Harry, Seb, Jake & Toby's local car wash.

## Features
- Book 30-min time slots (9am–5pm, next 14 days, no Sundays)
- Three services: Exterior £10 · Interior £10 · Full Valet £20
- **Pay in advance** via Stripe (card payment before slot is confirmed)
- **Pay on completion** (cash or card on the day)
- Bookings stored in **Supabase** (syncs across all devices/phones)
- Admin panel (PIN-protected) with daily view, revenue total, mark paid/complete
- Falls back to localStorage if Supabase isn't configured

---

## Setup: Supabase (free tier is plenty)

1. Go to [supabase.com](https://supabase.com) → New Project
2. In the SQL editor, run this to create the bookings table:

```sql
create table bookings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  address text,
  service text not null,         -- 'exterior' | 'interior' | 'both'
  date date not null,
  time text not null,
  payment_method text not null,  -- 'oncompletion' | 'advance'
  notes text,
  status text default 'confirmed', -- 'confirmed' | 'pending_payment' | 'paid' | 'complete'
  paid_at timestamptz,
  created_at timestamptz default now()
);

-- Allow anyone to insert bookings (public booking form)
alter table bookings enable row level security;
create policy "Anyone can book" on bookings for insert with check (true);

-- Only allow reading/updating with the anon key (admin panel uses same key)
create policy "Anyone can read" on bookings for select using (true);
create policy "Anyone can update" on bookings for update using (true);
```

3. Go to Project Settings → API → copy **Project URL** and **anon public** key
4. Add to your `.env.local`:

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
```

---

## Setup: Stripe Payments (free to create, ~1.5% + 20p per transaction)

1. Create a [Stripe account](https://stripe.com)
2. Go to **Payment Links** → Create 3 links:
   - **Exterior Wash** — £10 fixed price
   - **Interior Clean** — £10 fixed price
   - **Full Valet** — £20 fixed price
3. For each link, under **After payment** set the redirect to:
   `https://your-site.com?booking_id={CHECKOUT_SESSION_ID}&payment=success`
   (Stripe will fill in the session ID — we use `client_reference_id` instead, set by the app)
4. Copy each Payment Link URL into `.env.local`:

```
VITE_STRIPE_LINK_EXTERIOR=https://buy.stripe.com/xxx
VITE_STRIPE_LINK_INTERIOR=https://buy.stripe.com/yyy
VITE_STRIPE_LINK_BOTH=https://buy.stripe.com/zzz
```

> **Note on Payment Links:** Stripe Payment Links don't natively support dynamic return URLs.
> The app passes `?client_reference_id=BOOKING_ID` to Stripe so you can match payments to bookings
> in the Stripe Dashboard. For the return redirect to work automatically, consider upgrading to
> Stripe Checkout Sessions via a small serverless function (Netlify/Vercel functions, free tier).
> Otherwise, the admin panel has a "Mark paid" button to confirm manually.

---

## .env.local (copy from .env.example)

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_STRIPE_LINK_EXTERIOR=
VITE_STRIPE_LINK_INTERIOR=
VITE_STRIPE_LINK_BOTH=
VITE_ADMIN_PIN=1234
```

Change `VITE_ADMIN_PIN` before going live!

---

## Deploy (free)

### Netlify (recommended)
1. Push repo to GitHub
2. netlify.com → New Site → Import from Git
3. Build: `npm run build` | Publish: `dist`
4. Add env vars in Netlify → Site Settings → Environment Variables

### Vercel
```bash
npm i -g vercel && vercel
```
Add env vars in Vercel dashboard.

---

## Local dev

```bash
npm install
npm run dev   # http://localhost:5173
```
