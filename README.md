# Branded IPTV Web Player

A branded, Netflix-style web player for IPTV subscribers to watch their own subscriptions in a PC or mobile browser.
This service **does not host or sell content**—it acts as a thin proxy for the subscriber's own provider account.

## Easy Branding (No Coding Needed)
1. Replace `public/assets/logo.png` with your own logo.
2. Edit `config/brand.json` to change:
   - `siteName` / `siteNameAr`
   - `colors` (`primary`, `secondary`, `background`, `surface`, `text`)
   - `reminderDays` (default `15`)
   - `contacts` (WhatsApp, Telegram, Instagram, X, TikTok, Snapchat, Phone, Email)

## Run Locally
1. Install Node.js (v18+ recommended).
2. Open a terminal in the project folder and run:
   ```bash
   npm install
   cp .env.example .env
   npm start
