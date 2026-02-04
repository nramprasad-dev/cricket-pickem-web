
# Cricket Pick'em – AWS Serverless Starter (DynamoDB)

This repository is a production-ready starter for **Cricket Pick'em** running on **AWS** using:

- **Cognito** for auth (email-as-username), with a **global-admins** group and a **Pre-Token Generation** Lambda that injects a `global_admin` claim.
- **API Gateway (REST)** + **Lambda (Node/TypeScript)** for all business logic.
- **DynamoDB** (single-table) with **GSIs** and **Streams** → Scorer Lambda (leaderboard & streaks projection).
- **Next.js** (App Router) frontend to be hosted via **Amplify Hosting** (connect through Amplify Console).

> Default League: **IPL 2026** (created on first deploy via a seeding script or admin UI).

---

## Monorepo Layout

```
/infra           # AWS CDK (TypeScript) – creates Cognito, API Gateway, Lambdas, DynamoDB
/services/api    # Lambda source (TypeScript) – handlers for leagues, invites, matches, picks, leaderboard, me
/web             # Next.js (TypeScript) – UI for leagues, matches/picks, leaderboard, admin
/scripts         # One-off scripts for migration (Supabase → DynamoDB) and recompute utilities
```

---

## Prerequisites
- Node.js 18+
- AWS CLI configured (`aws configure`)
- CDK v2: `npm i -g aws-cdk` (one-time)

---

## Bootstrap & Deploy Infra

```bash
# 1) Install deps for all packages
npm install --workspaces

# 2) Bootstrap CDK (first time per account/region)
cd infra
cdk bootstrap

# 3) Deploy the stack
cdk deploy --all
```

During deploy, CDK will output environment variables/ARNs you’ll need (User Pool ID, Client ID, Table name, API URL). Copy them into the web app `.env`.

---

## Configure Cognito Hosted UI (recommended)
After deploy, in AWS Console → Cognito → User pools → App client → Hosted UI, add Callback URLs:
- `http://localhost:3000/api/auth/callback`
- Your Amplify domain callback once connected.

Create **Group** `global-admins` and add your email `n.ramprasad@gmail.com`. The Pre-Token-Gen Lambda adds `global_admin: true` into the ID token for users in this group.

---

## Frontend (Dev)

```bash
cd web
cp .env.example .env.local
# Fill NEXT_PUBLIC_API_URL, NEXT_PUBLIC_COGNITO_* from CDK outputs
npm run dev
```

---

## Amplify Hosting
Connect the `/web` subfolder in Amplify Console to your repo (GitHub or CodeCommit). Use the default Next.js build:

```
# Amplify build settings (example)
frontend:
  phases:
    preBuild:
      commands:
        - npm ci
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: .next
    files:
      - '**/*'
  cache:
    paths:
      - node_modules/**/*
```

> Ensure the web app environment variables are set in Amplify (API URL, Cognito Pool/Client IDs, Region, Cognito domain, etc.).

---

## Migration (Supabase → DynamoDB)

1) Export Postgres tables with the provided connection string **locally** (never commit credentials): `users`, `matches`, `picks`, `score_events`.
2) Transform and import using scripts in `/scripts`.
3) Create Cognito users via AdminCreateUser (temp passwords) or hook a migration Lambda if desired (not included by default).

> **Security**: Rotate the Supabase connection string after export.

---

## Add More Global Admins Later
Cognito → User Pools → Groups → **global-admins** → Add users by email/username. They receive `global_admin` claim on next token refresh.

---

## Environment Variables

### Web (`/web/.env.example`)
```
NEXT_PUBLIC_API_URL=
NEXT_PUBLIC_REGION=
NEXT_PUBLIC_COGNITO_USER_POOL_ID=
NEXT_PUBLIC_COGNITO_CLIENT_ID=
NEXT_PUBLIC_COGNITO_DOMAIN=
```

### API Lambdas (`/services/api/.env.example`)
```
REGION=
TABLE_NAME=
USER_POOL_ID=
DEFAULT_LEAGUE_ID=ipl-2026
DEFAULT_LEAGUE_NAME=IPL 2026
```

---

## Notes
- Picks are locked at `startTime - 35 minutes` (5 minutes before toss) and hidden from others until lock.
- Scoring uses **dynamic pool** for correct users, **-10** for incorrect and **no-pick**, and streak **±20 at every multiple of 5**.

