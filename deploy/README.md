# Hollowmere Deployment

Deployment configuration for the public https deployment (Req 34.9). Each part has its own
section below. Nothing here creates cloud resources by itself; the commands are run by hand
or from CI.

## Client

The Hollowmere_Client is a static Vite build (`client/dist/web`) served from a private
**AWS S3 bucket behind Amazon CloudFront** over https. The design names "a static host with a
CDN" and "a container host such as AWS" for the server, so the client uses the plain AWS
static-site setup next to it. The configuration is Terraform in `deploy/client/`, because
Terraform can load the CloudFront Function and the CSP from files instead of copying them
inline.

| File                              | What it is                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `deploy/client/main.tf`           | S3 bucket (private, CloudFront-only access), CloudFront distribution, behaviors, headers      |
| `deploy/client/variables.tf`      | Inputs: bucket name, server domain, custom domain and certificate                             |
| `deploy/client/outputs.tf`        | Bucket name, distribution id, public site URL                                                 |
| `deploy/client/viewer-request.js` | CloudFront Function: SPA fallback for `/` and `/s/*`, strips `/colyseus` for the World_Server |

### Build-time environment

The client reads its server URLs when it is built (Vite `VITE_*` variables, from
`client/.env.production` or the process environment). `vite build` validates them with
`validateClientDeployEnv` in `client/vite/production-env.ts` and stops with a message naming
the variable when a value is missing or not https/wss.

| Variable                | Required | Value                                                                                          |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `VITE_LIVEKIT_URL`      | yes      | LiveKit signal URL, `wss://` or `https://` (for example `wss://livekit.example.com`)           |
| `VITE_WORLD_SERVER_URL` | no       | Unset for same-origin routing (recommended). Otherwise the server's `https://` origin, no path |

```sh
VITE_LIVEKIT_URL=wss://livekit.example.com npm run build -w @hollowmere/client
```

The build writes two outputs:

- `client/dist/web/`: the site to upload. Its `index.html` carries the full Content Security
  Policy in a `<meta>` tag, so the policy holds on any static host.
- `client/dist/deploy/content-security-policy.txt`: the same policy in header form (plus
  `frame-ancestors 'none'`, which only works as a header). Terraform reads it for the CloudFront
  response headers, so the header always names the hosts the bundle connects to. Build before
  running `terraform plan`.

### Server routing: same-origin (recommended) or cross-origin

**Same-origin (default).** Build without `VITE_WORLD_SERVER_URL` and set Terraform's
`world_server_domain` to the World_Server's https host name. CloudFront then sends
`/api/*` and `/colyseus/*` (HTTP and the room WebSocket) to the server with caching off and all
viewer headers, cookies, and query strings forwarded; the viewer-request function strips the
`/colyseus` prefix because the server serves Colyseus at its root, as the Vite dev proxy does.
The `hollowmere_session` cookie is then first-party on the site's own domain, so its
SameSite=Lax setting works as in development. The server still needs:

- `ALLOWED_ORIGINS` set to the site origin (for example `https://hollowmere.example.com`), since
  CloudFront sends the server's own host name as `Host` and the browser's `Origin` is the site.
- To see the request as https (TLS on the server, or Express `trust proxy` behind its load
  balancer) so the session cookie gets `Secure`.

**Cross-origin.** Build with `VITE_WORLD_SERVER_URL=https://api.example.com` and leave
`world_server_domain` empty. The client then calls `https://api.example.com/api/...` and
Colyseus at `https://api.example.com` (its root), and the CSP's `connect-src` includes that
origin. This mode has cookie and CORS costs:

- The server's `ALLOWED_ORIGINS` must list the client origin; the API answers CORS with
  credentials only for allowed origins, and Colyseus matchmaking and the WebSocket upgrade must
  accept the same origin.
- The session cookie is SameSite=Lax, so browsers send it on `fetch` and WebSocket requests only
  when the client and server are **same-site** (same registrable domain, such as
  `hollowmere.example.com` and `api.example.com`). Across different sites (for example a
  `*.cloudfront.net` client and a load-balancer host name; `cloudfront.net` is a public suffix,
  so each distribution is its own site) the cookie is not sent, the join cannot be resumed, and
  browsers that block third-party cookies refuse it outright.

Use same-origin routing unless the client and server share a registrable domain.

### Provision (Terraform)

```sh
cd deploy/client
terraform init
terraform apply \
  -var bucket_name=hollowmere-client-example \
  -var world_server_domain=world.example.com \
  -var 'aliases=["hollowmere.example.com"]' \
  -var acm_certificate_arn=arn:aws:acm:us-east-1:123456789012:certificate/example
```

Without `aliases` and `acm_certificate_arn`, the site is served at its `*.cloudfront.net` name
with CloudFront's certificate. A custom domain needs an ACM certificate in `us-east-1` and a DNS
record (CNAME or Route 53 alias) pointing at the distribution. `site_url` in the outputs is the
public https URL.

### Upload and caching

Cache-Control is set as S3 object metadata on upload; CloudFront's managed CachingOptimized
policy honors it at the edge and passes it to browsers.

| Path                        | Cache-Control                         | Why                                                          |
| --------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| `/_app/*`                   | `public, max-age=31536000, immutable` | Vite bundles are content-hashed; a change gets a new name    |
| `/assets/*`                 | `public, max-age=3600`                | Generated assets are not hashed, so they may change in place |
| `/fonts/*`                  | `public, max-age=3600`                | Bundled fonts, also not hashed                               |
| `/index.html` (`/`, `/s/*`) | `no-cache`                            | Always revalidated, so a deploy is picked up at once         |

```sh
BUCKET=$(terraform -chdir=deploy/client output -raw bucket_name)
DIST=$(terraform -chdir=deploy/client output -raw distribution_id)
# Bundles first (old ones are kept for open tabs), index.html last.
aws s3 sync client/dist/web/_app "s3://$BUCKET/_app" --cache-control "public, max-age=31536000, immutable"
aws s3 sync client/dist/web/assets "s3://$BUCKET/assets" --delete --cache-control "public, max-age=3600"
aws s3 sync client/dist/web/fonts "s3://$BUCKET/fonts" --delete --cache-control "public, max-age=3600"
aws s3 cp client/dist/web/index.html "s3://$BUCKET/index.html" --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/index.html" "/assets/*" "/fonts/*"
```

A later improvement is a versioned asset path (for example `/assets/<content-hash>/...`), which
would let `/assets/*` be immutable too.

### Routing and 404s

The viewer-request function rewrites only `/` and `/s/{spaceId}` (Invite_Links) to
`/index.html`. Every other path, including `/assets/*`, `/_app/*`, and `/fonts/*`, goes to the
bucket unchanged. CloudFront is allowed to list the bucket, so a missing key is a 404 rather than
a 403, and the distribution has no custom error responses, so a missing asset or bundle is never
answered with `index.html`. The routing is unit-tested in `client/vite/viewer-request.test.ts`.

### Security headers

One CloudFront response headers policy applies to every behavior:

- `Content-Security-Policy`: from `client/dist/deploy/content-security-policy.txt`. Everything
  loads from the site's own origin: scripts, styles, fonts, images (`data:` and `blob:` for
  Phaser textures), and media (`blob:`). `connect-src` allows `'self'` (same-origin `/api` and
  the `/colyseus` WebSocket), the LiveKit host over `wss:` and `https:` (the SDK uses https for
  its connection check), and the World_Server origin in cross-origin mode. There is no
  `unsafe-eval` and no third-party source; `style-src-attr 'unsafe-inline'` allows only style
  attributes, which Phaser's iOS viewport probe sets. `frame-src https:` lets the Link_Panel
  show a Cursed_Bookshelf's https page in a sandboxed frame; the frame cannot load scripts,
  styles, or images into the app itself.
- `Strict-Transport-Security: max-age=31536000` (subdomains are not included, so other hosts on
  the domain are unaffected).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`.
- `Permissions-Policy: camera=(self), microphone=(self), display-capture=(), geolocation=(), payment=(), usb=()`.

### Other static hosts

The build output does not depend on CloudFront. On another host or CDN, keep the same rules:
serve `index.html` for `/` and `/s/*` only, 404 for any other missing file, the Cache-Control
values above, the headers above (the CSP header value is in
`client/dist/deploy/content-security-policy.txt`), and, for same-origin routing, proxy `/api/*`
as is and `/colyseus/*` with the prefix stripped (WebSocket upgrades included) to the server.

## Server

The World_Server (Colyseus rooms plus the Space, Session, Media, and Chat services) runs as one
container on **Amazon ECS on Fargate** behind an **Application Load Balancer** that terminates
TLS, so browsers reach it over https and wss. The client's CloudFront distribution uses the
load balancer's host name (`world_server_domain`, for example `world.example.com`) as its
server origin.

| File                                         | What it is                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| `server/Dockerfile`                          | Multi-stage image; `runtime` (default) and `migrate` targets                 |
| `.dockerignore`                              | Build-context filter (repository root): no `node_modules`, `.env`, or assets |
| `deploy/server/task-definition.json`         | ECS task definition template for the World_Server                            |
| `deploy/server/migrate-task-definition.json` | ECS task definition template for the one-off migration job                   |
| `deploy/server/execution-role-policy.json`   | IAM policy for the task execution role: read the three secrets, pull, log    |

The JSON files are templates with `${NAME}` placeholders. Render them with `envsubst` (or by
hand) before registering them:

| Placeholder           | Example                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| `AWS_ACCOUNT_ID`      | `123456789012`                                                         |
| `AWS_REGION`          | `us-east-1`                                                            |
| `IMAGE_TAG`           | the git commit SHA of the build                                        |
| `CLIENT_ORIGIN`       | `https://hollowmere.example.com` (comma-separate several)              |
| `LIVEKIT_DOMAIN`      | `livekit.example.com`                                                  |
| `TURN_DOMAIN`         | `turn.example.com` (only in `deploy/livekit/livekit.yaml`)             |
| `LIVEKIT_VERSION`     | a pinned `livekit/livekit-server` release tag                          |
| `DATABASE_SECRET_ARN` | full ARN of the `hollowmere/database` secret (see [Secrets](#secrets)) |
| `LIVEKIT_SECRET_ARN`  | full ARN of the `hollowmere/livekit` secret                            |
| `ATTACHMENTS_BUCKET`  | `hollowmere-attachments` (the S3 bucket for Attachment bytes)          |
| `S3_SECRET_ARN`       | full ARN of the `hollowmere/s3` secret                                 |

### Image

The build context is the repository root, because the server imports the `shared` workspace
as TypeScript source and runs it with `tsx` (now a server `dependency`, since it is needed at
run time). The `build` stage installs the server and Asset_Generator workspaces, runs
`prisma generate` (the server's `postinstall`), and runs `npm run assets`. `assets/` is
generated output and is excluded from the build context, so the image never depends on a stale
local copy; the generator is deterministic, so the files match `npm run assets` on any machine.
The runtime image takes only the two generated files the server reads at startup,
`assets/maps/hollowmere-office.json` and `assets/characters/part-catalog.json`.

The `runtime` stage is `node:22-bookworm-slim` with production dependencies of the server
only (`npm ci --omit=dev --workspace @hollowmere/server`), `NODE_ENV=production`, the
non-root `node` user, `EXPOSE 2567`, and a `HEALTHCHECK` on `GET /health`. It also adds the
Amazon RDS CA bundle and sets `NODE_EXTRA_CA_CERTS`, so node-postgres can verify the database
certificate. No secret is baked into the image.

```sh
# From the repository root (documented only; Docker is not part of the local toolchain).
docker build -f server/Dockerfile -t hollowmere-server:$IMAGE_TAG .
docker build -f server/Dockerfile --target migrate -t hollowmere-migrate:$IMAGE_TAG .
# Tag and push both to ECR repositories named hollowmere-server and hollowmere-migrate.
```

### Environment

| Variable                | Source          | Value in production                                                           |
| ----------------------- | --------------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`              | task definition | `production`                                                                  |
| `PORT`                  | task definition | `2567` (the default)                                                          |
| `TRUST_PROXY`           | task definition | `1`: trust the ALB's `X-Forwarded-*` headers (see below)                      |
| `ALLOWED_ORIGINS`       | task definition | the client's https origin, for example `https://hollowmere.example.com`       |
| `LIVEKIT_URL`           | task definition | `https://livekit.example.com` (the server SDK uses https for the LiveKit API) |
| `DATABASE_URL`          | Secrets Manager | `hollowmere/database` key `url`                                               |
| `LIVEKIT_API_KEY`       | Secrets Manager | `hollowmere/livekit` key `apiKey`                                             |
| `LIVEKIT_API_SECRET`    | Secrets Manager | `hollowmere/livekit` key `apiSecret`                                          |
| `HOLLOWMERE_BLOB_STORE` | task definition | `s3` (Attachment bytes; see [Attachment storage](#attachment-storage))        |
| `S3_BUCKET`             | task definition | the Attachments bucket, for example `hollowmere-attachments`                  |
| `S3_REGION`             | task definition | the bucket's region, for example `us-east-1`                                  |
| `S3_ACCESS_KEY_ID`      | Secrets Manager | `hollowmere/s3` key `accessKeyId`                                             |
| `S3_SECRET_ACCESS_KEY`  | Secrets Manager | `hollowmere/s3` key `secretAccessKey`                                         |
| `HOLLOWMERE_STORE`      | unset           | development only; the server refuses `memory` when `NODE_ENV=production`      |
| `HOLLOWMERE_MEDIA`      | unset           | development only; the server refuses `off` when `NODE_ENV=production`         |

`TRUST_PROXY` is a hop count from 0 to 10 (unset or 0 trusts none). Behind the ALB, `1` makes
`req.secure` follow the ALB's `X-Forwarded-Proto`, so the `hollowmere_session` cookie gets the
`Secure` flag. The ALB overwrites `X-Forwarded-Proto` with its own listener protocol, so `1`
is also right when CloudFront sits in front of the ALB (CloudFront connects to the ALB over
https only). Never set it when clients can reach the container directly: a client could then
forge the header. `true` is rejected for the same reason.

### Attachment storage

Chat Attachments need the `s3` Blob_Store in the container. The task runs with a read-only
root filesystem and only an ephemeral `/tmp`, so `HOLLOWMERE_BLOB_STORE=disk` cannot write
there, and anything in `/tmp` is lost when the task is replaced. Create a private bucket
(block all public access, default encryption on) and a `hollowmere/s3` secret with the keys
`accessKeyId` and `secretAccessKey` of an IAM user limited to `s3:PutObject`,
`s3:GetObject`, and `s3:DeleteObject` on `arn:aws:s3:::${ATTACHMENTS_BUCKET}/*`. To use the
task role instead of static keys, remove the two `S3_*` entries from `secrets` (and
`${S3_SECRET_ARN}` from the execution role policy) and grant the task role the same three
actions; the server then uses the AWS default credential chain. `S3_ENDPOINT` is only for
S3-compatible services such as MinIO. Downloads always go through the server, so the bucket
never needs a public URL or CORS rules. The server sweeps unattached uploads older than 1 hour
every 10 minutes.

### Load balancer and network

- **ALB** in public subnets. Listener 443 HTTPS with an ACM certificate for
  `world.example.com`; listener 80 redirects to 443. Idle timeout **120 s** (WebSockets are
  long-lived; Colyseus pings every few seconds, so a dropped connection is still noticed). The
  ALB passes WebSocket upgrades through with no extra setting.
- **Target group**: protocol HTTP, port 2567, target type `ip` (Fargate), health check
  `GET /health` expecting `200`, deregistration delay 30 s. `/health` is liveness only and
  answers while PostgreSQL is down, so a database outage does not cycle the task.
- **ECS service**: desired count **1**, `minimumHealthyPercent` 0 and `maximumPercent` 100, so a
  deploy never runs two World_Servers side by side (a deploy has a few seconds of downtime;
  clients reconnect). Tasks run in private subnets with a NAT gateway for outbound traffic
  (ECR, Secrets Manager, CloudWatch Logs, and the LiveKit API on its public https URL).
- **Security groups**: `alb-sg` allows 443 and 80 from the internet (or only from the
  CloudFront origin-facing managed prefix list `com.amazonaws.global.cloudfront.origin-facing`
  in same-origin mode); `server-sg` allows TCP 2567 from `alb-sg` only; `db-sg` is described
  under [Database](#database).
- **IAM**: the execution role gets `deploy/server/execution-role-policy.json` (add `kms:Decrypt`
  if the secrets use a customer-managed KMS key). The task role needs no permissions; the only AWS
  API the server calls is S3, with the `hollowmere/s3` keys (see
  [Attachment storage](#attachment-storage)).

### One instance in P0

Colyseus rooms live in process memory (one room per Space, `filterBy(['spaceId'])`), so P0 runs
exactly **one** World_Server task. A second task would split a Space into two rooms whose
visitors cannot see or hear each other. Scaling out needs, together:

1. The Colyseus Redis presence and driver (`@colyseus/redis-presence`, `@colyseus/redis-driver`)
   on a shared Redis (ElastiCache), so every process sees every room.
2. Sticky sessions on the target group (load-balancer cookie), so a client's matchmaking
   request and WebSocket reach the process that owns its room, or Colyseus's public-address
   routing per process.
3. `maximumPercent` above 100 for rolling deploys.

### Shutdown

ECS stops a task with `SIGTERM`, then `SIGKILL` after `stopTimeout` (30 s). The image runs
`node --import tsx src/index.ts` directly (no npm or tsx CLI wrapper), so the signal reaches the
server, and the task definition enables an init process for signal forwarding and zombie
reaping. Colyseus's own signal handler (registered by `new Server()` for `SIGINT`, `SIGTERM`,
and `SIGUSR2`) disconnects every client and disposes every room (each SpaceRoom runs its
leave handling and waits for its pending writes), closes the WebSocket transport, runs the server's shutdown hook (Prisma disconnect), and exits.

### Migrations (one-off, not on container start)

Schema migrations run as a separate one-off task, once per release, **before** the new
World_Server task starts. The `migrate` image runs the server's `db:migrate` script
(`prisma migrate deploy`), which applies `server/prisma/migrations/` and is a no-op when the
database is current. Running it on every container start is avoided: it would race between
tasks and make every restart depend on migration rights.

```sh
# 1. Snapshot the database first (back up before migrating).
aws rds create-db-snapshot --db-instance-identifier hollowmere \
  --db-snapshot-identifier "hollowmere-pre-$IMAGE_TAG"
# 2. Run the migration task in the server's subnets and security group, and wait for exit 0.
aws ecs run-task --cluster hollowmere --launch-type FARGATE \
  --task-definition hollowmere-migrate \
  --network-configuration "awsvpcConfiguration={subnets=[subnet-private-a,subnet-private-b],securityGroups=[sg-server],assignPublicIp=DISABLED}"
# 3. Then update the service to the new hollowmere-server task definition revision.
```

Release order: push both images, snapshot, run the migration task, update the World_Server
service, then upload the client (see [Client](#client)).

## LiveKit

LiveKit (the WebRTC SFU, one LiveKit room per Space) runs on its own **EC2 instance** with an
Elastic IP, as an ECS task on the EC2 launch type with **host networking**
(`deploy/livekit/task-definition.json`). WebRTC media needs UDP, and the ICE candidates LiveKit
advertises must be the host's public IP, so it cannot sit behind the ALB (no UDP) and does not
fit Fargate. A compute-optimized instance (for example `c6i.large`) in a public subnet is enough
for the demo.

| File                                  | What it is                                                          |
| ------------------------------------- | ------------------------------------------------------------------- |
| `deploy/livekit/livekit.yaml`         | LiveKit config template: ports, external IP, embedded TURN over TLS |
| `deploy/livekit/task-definition.json` | ECS task definition template (EC2 launch type, host network)        |

Put the rendered config at `/etc/hollowmere/livekit.yaml` on the instance (for example from user
data); the task mounts it read-only. Without ECS, the same container runs as:

```sh
docker run -d --name livekit --restart unless-stopped --network host \
  -e LIVEKIT_KEYS -v /etc/hollowmere/livekit.yaml:/etc/livekit.yaml:ro \
  livekit/livekit-server:$LIVEKIT_VERSION --config /etc/livekit.yaml
```

### TLS

A **Network Load Balancer** terminates TLS with ACM certificates:

- Listener TLS 443 to target TCP 7880 (certificate for `livekit.example.com`): signaling for
  browsers (`wss://livekit.example.com`, the client's `VITE_LIVEKIT_URL`) and the LiveKit API
  for the World_Server (`https://livekit.example.com`, its `LIVEKIT_URL`). Target health check:
  HTTP `GET /` on 7880.
- Listener TLS 5349 to target TCP 5349 (certificate for `turn.example.com`): TURN over TLS.
  `turn.external_tls: true` tells LiveKit the load balancer handles TLS, so LiveKit needs no
  certificate files.

DNS: `livekit.example.com` and `turn.example.com` are alias records for the NLB. Media (ICE/UDP,
ICE/TCP, TURN/UDP) goes straight to the instance's Elastic IP, which `rtc.use_external_ip`
discovers through STUN (the instance needs outbound UDP).

### Ports and firewall rules

| Port      | Protocol | Purpose                        | Instance security group allows from |
| --------- | -------- | ------------------------------ | ----------------------------------- |
| 7880      | TCP      | Signaling and API (behind NLB) | the NLB's subnets only              |
| 5349      | TCP      | TURN/TLS (behind NLB)          | the NLB's subnets only              |
| 7881      | TCP      | ICE over TCP (`rtc.tcp_port`)  | `0.0.0.0/0`                         |
| 7882      | UDP      | ICE over UDP (`rtc.udp_port`)  | `0.0.0.0/0`                         |
| 3478      | UDP      | TURN/UDP (`turn.udp_port`)     | `0.0.0.0/0`                         |
| 443, 5349 | TCP      | NLB TLS listeners              | `0.0.0.0/0` (NLB security group)    |

Outbound: allow all (STUN for the external IP, ACME is not used). `rtc.udp_port` is one
multiplexed UDP port; a port range (`rtc.port_range_start`/`port_range_end`, for example
50000-60000) also works but needs that whole range open. If clients sit behind firewalls that
only allow 443, move TURN/TLS to 443 on a second NLB or IP.

### API keys

LiveKit reads its keys from the `LIVEKIT_KEYS` environment variable (`"<api key>: <api secret>"`),
injected from the `hollowmere/livekit` secret's `keys` field; `livekit.yaml` holds no keys. The
World_Server's `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` come from the `apiKey` and `apiSecret`
fields of the **same** secret, and `keys` must be exactly `apiKey + ": " + apiSecret`, or every
token the server signs is rejected. The secret must be at least 32 characters
(`openssl rand -base64 32`). The keys stay on the server side: the client is built with the
LiveKit URL only and receives a short-lived, per-User token from the World_Server.

**Alternative: LiveKit Cloud.** Skip `deploy/livekit/`, set `LIVEKIT_URL` (server) and
`VITE_LIVEKIT_URL` (client) to the Cloud project's URL, and put the project's API key and secret
in `hollowmere/livekit` (`apiKey`, `apiSecret`). LiveKit Cloud handles TLS, UDP, and TURN.

### Secrets

Three AWS Secrets Manager secrets, all JSON. ECS injects single fields into the containers as
environment variables (`valueFrom: "<secret ARN>:<field>::"`); no secret appears as a plain
`environment` value, in an image, in `livekit.yaml`, or in the client build.

| Secret                | Field             | Used by                             |
| --------------------- | ----------------- | ----------------------------------- |
| `hollowmere/database` | `url`             | World_Server `DATABASE_URL`         |
| `hollowmere/database` | `migrateUrl`      | migration task `DATABASE_URL`       |
| `hollowmere/livekit`  | `apiKey`          | World_Server `LIVEKIT_API_KEY`      |
| `hollowmere/livekit`  | `apiSecret`       | World_Server `LIVEKIT_API_SECRET`   |
| `hollowmere/livekit`  | `keys`            | LiveKit `LIVEKIT_KEYS`              |
| `hollowmere/s3`       | `accessKeyId`     | World_Server `S3_ACCESS_KEY_ID`     |
| `hollowmere/s3`       | `secretAccessKey` | World_Server `S3_SECRET_ACCESS_KEY` |

ECS reads secrets when a task starts; after rotating one, redeploy the tasks.

## Database

PostgreSQL is **Amazon RDS for PostgreSQL** (16 or later), reachable only from the World_Server:

- A DB subnet group of **private subnets** only, `Publicly accessible: No`.
- `db-sg` allows TCP 5432 from `server-sg` only (the World_Server and the migration task both
  run in `server-sg`). Nothing else, including the ALB and the LiveKit instance, can connect.
- Storage encryption on, automated backups on, deletion protection on, and the parameter
  `rds.force_ssl = 1` so unencrypted connections are refused.

Connection strings (the database user needs table rights; the migration user also needs DDL
rights, and may be the same user in P0):

```text
url:        postgresql://hollowmere:<password>@<rds-endpoint>:5432/hollowmere?schema=public&sslmode=verify-full
migrateUrl: postgresql://hollowmere:<password>@<rds-endpoint>:5432/hollowmere?schema=public&sslmode=require
```

The server connects through `@prisma/adapter-pg` (node-postgres), where `sslmode=verify-full`
checks the certificate chain and host name against the RDS CA bundle in the image. The
migration task uses Prisma's own engine, which accepts `sslmode=require` (encrypted; the
connection stays inside the VPC). Characters such as `@`, `:`, or `/` in the password must be
percent-encoded.

On the first deploy, run the migration task once (see [Migrations](#migrations-one-off-not-on-container-start))
before starting the World_Server; the server never creates or alters tables itself.
