# Automatic WhatsApp messages (Admin → WhatsApp)

Without this setup, Admin → WhatsApp opens each member's chat in your own WhatsApp, one after
another, and you press send. With it, the site sends the messages itself through **WhatsApp's
official Business Platform (Cloud API)**, one every few seconds, while the page is open.

It uses the official platform on purpose. Tools that drive a normal WhatsApp account
automatically break WhatsApp's rules and get numbers banned.

## What it costs and what it allows

- Meta charges per message for business-initiated messages (marketing and utility templates),
  by country. Check the current Jordan rates in Meta's pricing page.
- A new business can reach **250 different people per 24 hours** with messages it starts. After
  Meta verifies the business, the limit goes to 2,000, then rises on its own with good quality.
- To message people who haven't written to the gym in the last 24 hours, the message must be an
  **approved template**. Plain text only reaches people inside that 24-hour window.
- Passwords can't be sent: they are stored scrambled. The login template sends the membership
  number and says the first password is the same number.

## Setup (once)

1. **A phone number for the gym's business WhatsApp.** It must not be in use in the normal
   WhatsApp or WhatsApp Business app (it moves to the platform).
2. **Meta Business account:** https://business.facebook.com → create it for GRAMS GYM.
3. **WhatsApp in Meta:** https://developers.facebook.com → My Apps → Create app → type
   *Business* → add the **WhatsApp** product → add the phone number and verify it with the code.
4. **A permanent token:** Business settings → Users → *System users* → add one (Admin) →
   *Add assets* → your app (full control) → *Generate token* with the permissions
   `whatsapp_business_messaging` and `whatsapp_business_management`. Copy it.
5. **The phone number ID:** WhatsApp → *API setup* in your app shows a *Phone number ID*
   (a long number, not the phone number itself).
6. **Vercel** → project → Settings → Environment Variables (Production):
   - `WHATSAPP_TOKEN` = the token (type **Secret**)
   - `WHATSAPP_PHONE_NUMBER_ID` = the phone number ID

   Then redeploy. Admin → WhatsApp now offers **Send automatically**.

## The two templates

WhatsApp Manager → *Message templates* → *Create template*. Category **Utility**, language
**Arabic** (`ar`); you can add English (`en`) to the same template too. The names must be exactly
these, because the page fills them in for the two presets. Meta reviews each one, usually within
minutes to a day.

**`gg_login`** — body:

```
مرحبا {{1}} 👋
رقم عضويتك في جرامز جيم: {{2}}
سجّل دخولك على {{3}}. أول مرة كلمة المرور هي نفس رقم العضوية، وبعدها اختر كلمة مرور خاصة فيك.
```

Variables: `{firstName}, {number}, {site}`

**`gg_renew`** — body:

```
مرحبا {{1}} 👋
اشتراكك في جرامز جيم بينتهي خلال {{2}} يوم. جدّده من {{3}} أو من الاستقبال.
```

Variables: `{firstName}, {daysLeft}, {site}`

Any other approved template works too: choose *Custom*, type its name, its language, and the
values for its variables in order.

## Sending

Admin → WhatsApp → pick the group → **Load** → **Send automatically** → **Start sending**.
Keep the page open; it sends one message every *gap* seconds (at least 10). You can pause and
come back later: it continues from the same member. If Meta answers with a problem that would
affect every message (wrong template, token expired, daily limit reached), it stops and shows
Meta's message. Every message sent or failed is in the audit log (`whatsapp.sent`,
`whatsapp.failed`).
