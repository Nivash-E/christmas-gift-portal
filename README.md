# Christmas Gift Portal 2026

Production-oriented React, Express and MySQL gift distribution portal with separate frontend and backend applications.

## Features

- Member OTP login with expiry, resend limits and brute-force attempt limits
- OTP registration for new mobile numbers with name and voting location name
- Automatic membership ID generation after phone verification
- Exactly-two-gift selection and duplicate request prevention
- Super Admin gift approval and rejection
- Opaque QR generation for approved gifts
- Public mobile QR confirmation page
- Member collection-location selection and Super Admin approval
- Secure collection contact details
- Server-calculated three-hour collection validity
- Super Admin-only QR verification and collection
- Automatic member portal updates after gift collection
- Website and SMS notifications
- Audit logs and transaction-protected approval/collection flows
- Protected HttpOnly-cookie sessions

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- MySQL 8.4

## Install

```powershell
Set-Location D:\christmas-gift-portal\frontend
npm install

Set-Location D:\christmas-gift-portal\backend
npm install
```

## Database setup

1. Start MySQL.
2. Create a MySQL user or enter the credentials of an existing user.
3. Import the schema:

```powershell
mysql -u <username> -p < D:\christmas-gift-portal\backend\database\schema.sql
```

The main schema file includes two local-development demo members. Remove or replace these records before deployment.
If the database was already initialized, re-run the schema file to apply the registration fields and collection-location options.

New mobile numbers can register by entering a name and voting location name after the portal prompts for those details. The account is created and marked eligible only after OTP verification. Existing eligible members can continue signing in with their mobile number.

## Environment

Copy the examples and replace placeholders:

```powershell
Copy-Item D:\christmas-gift-portal\frontend\.env.example D:\christmas-gift-portal\frontend\.env
Copy-Item D:\christmas-gift-portal\backend\.env.example D:\christmas-gift-portal\backend\.env
```

Required backend values:

- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`
- `JWT_SECRET`: at least 32 random characters
- `FRONTEND_URL`
- `PUBLIC_FRONTEND_URL` for the URL encoded into member QR codes
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD` for local development, or `ADMIN_PASSWORD_HASH` for production
- `SMS_PROVIDER=development` for local SMS simulation, or configure a real provider

Generate an admin password hash:

```powershell
node -e "console.log(require('bcryptjs').hashSync(process.argv[1],12))" 'replace-with-a-strong-password'
```

Set `ADMIN_PASSWORD_HASH` to that value and do not set `ADMIN_PASSWORD` in production.

## SMS configuration

The development SMS adapter logs messages and marks delivery as sent. It never sends a real SMS or exposes credentials.

For a real provider, set `SMS_PROVIDER` to a value other than `development` and configure `SMS_API_URL`, `SMS_API_KEY`, and optionally `SMS_SENDER`. The provider adapter requires the endpoint to accept:

```json
{"to":"919876543210","message":"notification text","sender":"optional-sender"}
```

Returned JSON may include an `id` for the provider delivery identifier.

## Run

Terminal 1:

```powershell
Set-Location D:\christmas-gift-portal\backend
npm run dev
```

Terminal 2:

```powershell
Set-Location D:\christmas-gift-portal\frontend
npm run dev
```

- Member frontend: http://localhost:5173
- Admin frontend: http://localhost:5173/admin
- Backend health: http://localhost:4000/api/health

## Scan member QR codes from a phone

The phone and development computer must be on the same Wi-Fi network. Find the computer's Wi-Fi IPv4 address:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -match 'Wi-Fi' -and $_.IPAddress -notlike '169.254*' } | Select-Object -ExpandProperty IPAddress
```

In `backend/.env`, set `PUBLIC_FRONTEND_URL` to `http://<computer-ip>:<vite-port>` and add that same origin to `FRONTEND_URL` alongside `http://localhost:5173`. Use the Vite port shown in its terminal output. Restart both servers, then open `http://<computer-ip>:<vite-port>` on the phone and scan the member QR. Do not use `localhost` on the phone; it refers to the phone itself. Allow Node.js through Windows Firewall on the private network if prompted.

## Build and check

```powershell
Set-Location D:\christmas-gift-portal\frontend
npm run build


Set-Location D:\christmas-gift-portal\backend
Get-ChildItem src -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
```

## Security and deployment

- Set `NODE_ENV=production`
- Set `COOKIE_SECURE=true` and HTTPS
- Restrict `FRONTEND_URL` to exact allowed origins
- Use strong JWT and admin secrets
- Configure an approved SMS provider
- Disable demo OTP output and remove demo members
- Run MySQL with least-privilege application credentials

## API overview

Authentication, member, gift, admin, QR and notification endpoints are under `/api`. The public confirmation endpoint is `GET /api/qr/:token`; only the Super Admin can verify and collect gifts.
