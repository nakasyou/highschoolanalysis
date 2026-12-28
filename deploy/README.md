# Deploying `highschoolanalysis` to `unko`

`highschoolanalysis` runs on `unko` as a `systemd --user` service (`highschoolanalysis.service`) executing `scripts/serve-workerd.mjs` via Node 24 + Miniflare (`workerd`) on `127.0.0.1:8788`.

## 1. One-time Host Setup on `unko`

1. Enable systemd lingering so user services start on boot and stay running after SSH logout:

   ```bash
   sudo loginctl enable-linger nakasyou
   ```

2. Create the shared directory and optional `.env` file:

   ```bash
   mkdir -p ~/apps/highschoolanalysis/shared/data
   cat <<'EOF' > ~/apps/highschoolanalysis/shared/.env
   TURNSTILE_SITE_KEY=1x00000000000000000000AA
   TURNSTILE_SECRET_KEY=
   MINKOU_SESSION_COOKIE=
   EOF
   chmod 600 ~/apps/highschoolanalysis/shared/.env
   ```

3. Configure `nginx` (or `cloudflared`) using [`deploy/nginx-highschoolanalysis.conf.example`](./nginx-highschoolanalysis.conf.example):

   ```bash
   sudo cp deploy/nginx-highschoolanalysis.conf.example /etc/nginx/sites-available/highschoolanalysis
   sudo ln -s /etc/nginx/sites-available/highschoolanalysis /etc/nginx/sites-enabled/highschoolanalysis
   sudo nginx -t && sudo systemctl reload nginx
   ```

## 2. Manual Deploy

From the `highschoolanalysis` repository root:

```bash
pnpm build
./deploy/deploy-unko.sh
```

By default `TARGET=unko`. Override with `TARGET=user@host` and optional `SSH_PORT=2222`.

## 3. GitHub Actions Secrets

Configure the following repository secrets in GitHub for [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml):

| Secret          | Required | Description                                         |
| --------------- | -------- | --------------------------------------------------- |
| `UNKO_SSH_KEY`  | Yes      | Private SSH key authorized for `nakasyou` on `unko` |
| `UNKO_HOST`     | Yes      | Hostname or IP of `unko`                            |
| `UNKO_USER`     | Yes      | SSH username (e.g. `nakasyou`)                      |
| `UNKO_SSH_PORT` | No       | SSH port (defaults to `22`)                         |
