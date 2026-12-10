# Deploying Mellow Miles

Deploys run only when you start them
([.github/workflows/deploy-server.yml](../.github/workflows/deploy-server.yml)):
GitHub → Actions → **Deploy to server** → *Run workflow*, then pick the branch to deploy.
Pushing code never deploys by itself.

## How a deploy works

1. GitHub Actions runs `npm ci` and `npm run build`.
2. `dist/` is uploaded with rsync to `DEPLOY_PATH/releases/<commit-sha>/`. Files that haven't
   changed since the live release are hard-linked, not uploaded again.
3. The `DEPLOY_PATH/current` symlink is switched to the new release in one step. nginx serves
   `current`, so visitors never see a half-uploaded site.
4. Only the last 5 releases are kept.

## Rolling back

```sh
cd DEPLOY_PATH
ls -1t releases                                   # newest first
ln -sfn releases/<older-sha> current.tmp && mv -Tf current.tmp current
```

No nginx reload is needed.

## GitHub settings (Settings → Secrets and variables → Actions)

| Name | Kind | Value |
|---|---|---|
| `DEPLOY_HOST` | secret | Server IP or hostname |
| `DEPLOY_USER` | secret | SSH user that owns `DEPLOY_PATH` (a dedicated `deploy` user, not root) |
| `DEPLOY_PORT` | secret | SSH port (optional, defaults to 22) |
| `DEPLOY_PATH` | secret | For example `/var/www/mellow-miles` |
| `DEPLOY_SSH_KEY` | secret | Private key of a key pair made only for deploys |
| `DEPLOY_KNOWN_HOSTS` | secret | Output of `ssh-keyscan -p <port> <host>`, which pins the server's identity |
| `SITE_URL` | variable | For example `https://mellowmiles.example`; the workflow checks it responds after deploying |

The workflow uses a GitHub environment named `production`. You can add required reviewers
there if deploys should wait for approval.

## One-time server setup

```sh
sudo apt install nginx rsync
sudo adduser --disabled-password deploy
sudo mkdir -p /var/www/mellow-miles/releases && sudo chown -R deploy: /var/www/mellow-miles
# add the deploy public key to /home/deploy/.ssh/authorized_keys
sudo cp deploy/nginx/mellow-miles.conf /etc/nginx/sites-available/mellow-miles   # then edit SERVER_NAME / DEPLOY_PATH
sudo ln -s /etc/nginx/sites-available/mellow-miles /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d <domain>                  # HTTPS
```
