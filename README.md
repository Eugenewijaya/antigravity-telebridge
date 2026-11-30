# Antigravity TeleBridge

Jembatan **Telegram Bot 24/7 (Vercel Serverless Webhook)** dan **Command Studio UI** untuk ekosistem 85 repositori **Antigravity Autonomous Stack** — 100% gratis di Vercel Hobby Plan (`Rp 0`).

## Fitur Utama
- **24/7 Serverless Webhook (`/api/telegram/webhook`)**: Menerima pesan dan tombol *inline keyboard* dari Telegram tanpa VM yang harus menyala terus-menerus, dilindungi verifikasi `X-Telegram-Bot-Api-Secret-Token`.
- **1-Click Bot Bridge UI**: Verifikasi `@BotFather` (`getMe`), daftarkan 12 menu perintah otomatis (`setMyCommands`), aktifkan/putuskan webhook (`setWebhook` / `deleteWebhook`), deteksi Chat ID, dan kirim pesan HTML langsung ke Telegram.
- **Interactive Bot Simulator (`/api/telegram/simulate`)**: Uji seluruh perintah (`/start`, `/stack`, `/video`, `/swe`, `/antislop`, `/browser`, `/cloud`, `/native`, `/search <keyword>`, `/bootstrap`, `/status`) langsung di browser sebelum menautkan token asli.
- **85-Repo Dispatch Library (`/api/catalog`)**: Filter dan kirim kartu repositori + perintah instalasi langsung ke chat Telegram Anda dalam 1 klik.

## Cara Menghubungkan Bot Telegram dalam 60 Detik

1. Buka **`@BotFather`** di Telegram, kirim `/newbot`, dan salin **Bot Token** Anda.
2. Buka halaman web Antigravity TeleBridge yang sudah live di Vercel, tempel token di langkah **01**, klik **Verifikasi Bot**, lalu klik **Aktifkan Webhook 24/7**.
3. Agar webhook membalas pesan secara permanen walaupun browser ditutup, simpan token terenkripsi ke Vercel Environment Variables:
   ```bash
   vercel env add TELEGRAM_BOT_TOKEN production
   vercel env add TELEGRAM_WEBHOOK_SECRET production
   vercel --prod
   ```

## Verifikasi Lokal
```bash
npm test
biome check api lib public tests
```
