# Wordroom shared vocabulary sync

This Worker provides public reads and password-protected writes for the shared word list. It stores only `word`, `meaning`, and `definition`; notes, articles, and personal review progress stay in each browser.

## Deploy

1. Create a Cloudflare account and authenticate Wrangler from this folder with `npx wrangler login`.
2. Deploy the Worker: `npx wrangler deploy`.
3. Generate a long random administrator password and set it as a Worker secret: `npx wrangler secret put SYNC_TOKEN`.
4. Copy the deployed `https://…workers.dev` address, append `/api/vocab`, and put that full URL in the root `sync-config.json` file as the `endpoint` value. Publish that one-file update to GitHub Pages.
5. Open the site, go to **我的词库**, enter the same administrator password once in **公开词库自动同步**, and click **保存并同步本机词库**.

The first public read initializes the Durable Object from the existing `shared-vocabulary.json`. Later reads return the live shared list. Every import in the administrator's browser sends the updated public fields to the Worker. Public visitors can read the list without a password.

Never put `SYNC_TOKEN` in the repository or in `sync-config.json`.

