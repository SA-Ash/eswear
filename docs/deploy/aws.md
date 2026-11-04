# Production on AWS: eswear.in

Everything runs on **one EC2 server** in Mumbai, with Docker Compose (`infra/aws/`):

```
Customers ──https──▶ Caddy (TLS, eswear.in + api.eswear.in)
                       ├─▶ web     Next.js website (proxies /api/* to the API privately)
                       └─▶ api     NestJS API ──▶ MongoDB Atlas (managed, outside AWS)
                           worker  emails/SMS, webhooks, outbox, crons
                           redis   queues, caches, rate limits (on the server)
Photos / invoices ──▶ S3        Images ──▶ ECR        Deploys ──▶ GitHub Actions → SSM
```

| Piece     | AWS service                                                                       | ~Cost / month                                                 |
| --------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Server    | EC2 `t3.small` (2 vCPU burstable, 2 GB, x86, free-tier eligible) + 20 GB gp3 disk | ~$19 + ~$1.60                                                 |
| Fixed IP  | Elastic IP (public IPv4 is billed)                                                | ~$3.60                                                        |
| Images    | ECR (private registry)                                                            | cents                                                         |
| Files     | S3 `ap-south-1`                                                                   | cents                                                         |
| Deploys   | SSM Run Command                                                                   | free                                                          |
| **Total** |                                                                                   | **~$25** (paid from the free-tier credits for up to 6 months) |

Only free-tier-eligible types can be launched on the free plan: `t3.micro`, `t3.small`, `t8i.micro`, `t8i.small`, `c7i-flex.large`… Use **`t3.small`**. The `.micro` types (1 GB) are too small for the website + API + worker + Redis. All of these are x86, so images are built as `linux/amd64` (the default).

---

## What you need before starting

- **AWS account** with a card added (that's where the credits come from), and region **Asia Pacific (Mumbai) `ap-south-1`**.
- **The AWS CLI** on this machine, logged in as an admin user (`aws configure`), for the setup in §1.
- **DNS access to eswear.in** (Hostinger).
- **MongoDB Atlas**: production database name `eswear_prod`, Network Access `0.0.0.0/0` (or the server's Elastic IP).
- **Live keys**:
  - Razorpay (website registered as `https://eswear.in`);
  - **MSG91 OTP Widget** (widget ID, token and auth key; phone is the only sign-in, so this is required);
  - Resend with `eswear.in` verified.
- **GitHub**: the `production` environment with a required reviewer (§4).

---

## 1. AWS resources (one-time)

All in `ap-south-1`.

1. **ECR repositories:** `eswear-server` and `eswear-web` (private). Add a lifecycle rule that keeps the last 20 images.
2. **S3 bucket** `eswear-prod-uploads`:
   - block all public access, versioning on;
   - CORS: allow `PUT` and `GET` from `https://eswear.in` (browsers upload straight to S3).
3. **IAM role for the instance** (`eswear-ec2`). Attach:
   - `AmazonSSMManagedInstanceCore` (deploys through SSM, no SSH);
   - `AmazonEC2ContainerRegistryReadOnly` (pull images);
   - an inline policy with `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on `arn:aws:s3:::eswear-prod-uploads/*`. The API uses the role, so **no S3 keys** are needed.
4. **IAM user for GitHub deploys** (`eswear-deploy`). Inline policy:
   - push to the two ECR repos: `ecr:GetAuthorizationToken`, `ecr:BatchCheckLayerAvailability`, `ecr:InitiateLayerUpload`, `ecr:UploadLayerPart`, `ecr:CompleteLayerUpload`, `ecr:PutImage`, `ecr:BatchGetImage`;
   - `ssm:SendCommand` on the instance and on the `AWS-RunShellScript` document;
   - `ssm:GetCommandInvocation`.

   Create an access key for GitHub (§4).

5. **Security group** `eswear-web`:
   - inbound **80** and **443** (TCP) from anywhere, plus **443/UDP** for HTTP/3;
   - **no port 22** (use SSM Session Manager for a shell).
6. **EC2 instance:**
   - Amazon Linux 2023 **x86_64** (64-bit x86), `t3.small`, 20 GB gp3;
   - role `eswear-ec2`, security group `eswear-web`;
   - **user data:** the contents of `infra/aws/bootstrap.sh`;
   - **metadata:** IMDSv2 required, **hop limit 2** (lets the containers use the instance role).
7. **Elastic IP:** allocate one and associate it with the instance.
8. **Billing:** set a **budget alert** at $20/month (Billing → Budgets).

## 2. The server (one-time)

Open a shell with **SSM Session Manager** (EC2 → Connect → Session Manager), then `sudo su - ec2-user`:

```bash
cd /opt/eswear
# Copy these four files from infra/aws/ in the repo:
#   docker-compose.yml  Caddyfile  deploy.sh  (chmod +x deploy.sh)
cp compose.env.example .env                 # REGISTRY=<account>.dkr.ecr.ap-south-1.amazonaws.com, DOMAIN…
cp env.production.example .env.production   # fill in every value (secrets!)
chmod 600 .env .env.production
```

`.env.production` holds all the live secrets. It stays only on the server, never in git.

## 3. DNS (Hostinger)

| Name            | Type             | Value                                                         |
| --------------- | ---------------- | ------------------------------------------------------------- |
| `@` (eswear.in) | A                | the Elastic IP                                                |
| `www`           | A                | the Elastic IP                                                |
| `api`           | A                | the Elastic IP                                                |
| Resend records  | TXT / MX / CNAME | from Resend → Domains (SPF, DKIM, return-path) + `_dmarc` TXT |

Remove the old Hostinger website records for `@` / `www`, but keep the MX records if your mailboxes are at Hostinger. Caddy gets the HTTPS certificates automatically, a minute after DNS points at the server.

## 4. GitHub (deploy pipeline)

Repo → Settings → Environments → **`production`** → _Required reviewers_: you (and/or the founder).

| Kind                | Name                                                                                  | Value                                                            |
| ------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Secret              | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`                                          | the `eswear-deploy` user's key                                   |
| Variable            | `AWS_DEPLOY_ENABLED`                                                                  | `true`                                                           |
| Variable            | `AWS_REGION`                                                                          | `ap-south-1`                                                     |
| Variable            | `ECR_REGISTRY`                                                                        | `<account-id>.dkr.ecr.ap-south-1.amazonaws.com`                  |
| Variable            | `AWS_INSTANCE_ID`                                                                     | `i-…`                                                            |
| Variable            | `AWS_PLATFORM`                                                                        | `linux/amd64` (default; t3 / t8i / c7i-flex)                     |
| Variable            | `PRODUCTION_WEB_URL` / `PRODUCTION_API_URL`                                           | `https://eswear.in` / `https://api.eswear.in`                    |
| Variable            | `GOOGLE_OAUTH_CLIENT_ID`                                                              | the Google client id (baked into the website build)              |
| Variable            | `MSG91_WIDGET_ID`, `MSG91_WIDGET_TOKEN`                                               | the MSG91 OTP Widget (public; baked into the website build)      |
| Variable (optional) | `FREE_DELIVERY`, `COD_ENABLED`, `EXPRESS_DELIVERY_ENABLED`, `REFILL_CHECKOUT_ENABLED` | the website's switches; keep them in step with `.env.production` |

## 5. Deploy

1. Merge to `main` (CI must be green).
2. **Actions → CI → Run workflow** (branch `main`) → approve **production**. This:
   1. builds the server and website images for the instance's CPU (x86, ~5–10 min);
   2. pushes them to ECR, tagged with the commit and `production`;
   3. runs `/opt/eswear/deploy.sh <commit>` on the instance through SSM, which pulls, runs migrations, restarts and prunes old images;
   4. waits for `https://api.eswear.in/ready`.
3. **First deploy only:** load the catalog, stock, launch sale, coupons and content:
   ```bash
   cd /opt/eswear && docker compose run --rm api seed
   ```

## 5b. Admin portal (first deploy)

The portal is at `https://eswear.in/admin` (staff sign in with email + password, not phone OTP).
Create the first super admin on the server; it prints a **temporary password** once:

```bash
cd /opt/eswear && docker compose exec api node dist/scripts/create-staff.js \
  --email owner@eswear.in --name "Owner" --role super_admin
# new temporary password for an existing account:
cd /opt/eswear && docker compose exec api node dist/scripts/create-staff.js --reset --email owner@eswear.in
```

Signing in with a temporary password gives no session: it emails a **link to verify the email and set a
new password** (typed twice, 30 minutes). The new password replaces the temporary one and signs them in;
after that, email + password is all it takes. "Forgot password?" emails the same kind of link. Five wrong
passwords lock that email for 15 minutes. Staff change their own email in **Your account**: password, then
a link opened from the current address and one from the new address; every session ends and the old
address is told.

After that, add and manage everyone else from **Staff** in the portal. Roles:

- **Admin**: dashboard counts, orders (no amounts), customers (no spend), inventory, reviews.
- **Super admin**: all of the above plus revenue, order amounts and payments, refunds, the launch sale,
  coupons, staff accounts and the audit log. The API enforces this, not just the screens.

## 6. Live integrations

- **Razorpay (Live):** webhook `https://api.eswear.in/v1/webhooks/razorpay` with `RAZORPAY_WEBHOOK_SECRET`; events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`. Delete the ngrok webhook.
- **Delivery:** we deliver ourselves (`SHIPPING_PROVIDER=own`, no courier account). Staff mark orders shipped / out for delivery / delivered, and cancel them, in `/admin/orders`.
- **Google:** the OAuth client already lists `https://eswear.in`. Sign-in is phone-only for now anyway.

## 7. Day to day

All commands run in `/opt/eswear`.

| Task             | Command                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs             | `docker compose logs -f api worker` (or `web`, `caddy`)                                                                                                     |
| Status           | `docker compose ps`                                                                                                                                         |
| Restart one part | `docker compose restart api`                                                                                                                                |
| Ops scripts      | `docker compose exec api node dist/scripts/<script>.js …` (runs in the live container; `docker compose run` would start the stale local `production` image) |
| Roll back        | `./deploy.sh <previous commit>` (list in `.deploy-history`)                                                                                                 |
| Change a setting | edit `.env.production`, then `docker compose up -d`                                                                                                         |
| Server updates   | monthly: `sudo dnf upgrade -y && sudo reboot` (containers restart on their own)                                                                             |

**Backups:** the database is Atlas (enable backups on the paid tiers; see `docs/runbooks/backup-restore.md`). The server itself holds no data worth keeping besides Redis queues, which can be rebuilt, and Caddy's certificates, which are reissued automatically. Taking an EBS snapshot before big changes is still cheap insurance.

## 8. Smoke test before telling customers

On `https://eswear.in`:

1. Sign up with a phone number: the SMS code arrives. Log out and log in again.
2. Add a Shield Boxer Brief: it shows ₹899, free delivery, no COD option.
3. Pay with **UPI QR**, then another order with a **card**. Both show **Paid**; the confirmation email arrives; `docker compose logs api` shows the Razorpay webhook `200`.
4. In `/admin/orders`, mark one test order **shipped** then **delivered** (the emails arrive), and cancel the other (refund starts; the "cancelled" email arrives).
5. Refund one payment (`docker compose exec api node dist/scripts/manual-refund.js --order ES-… --amount 899 --reason "launch test"`); `refund.processed` arrives.
6. Contact form and newsletter emails arrive.
