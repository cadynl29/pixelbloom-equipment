# Pixel Bloom Equipment

A private web app for keeping track of Pixel Bloom's production equipment:

- **Inventory**: every camera, lens, light and accessory gets an asset tag (PB-0001, PB-0002, …), with brand, model, serial number, where it's kept, purchase date and price, and photos.
- **Check out and return**: record who took what, their phone number, the project, and when it's due back. Several items go out on one checkout, and items can come back one at a time. Late items turn red.
- **Condition**: each item's condition (New, Good, Fair, Damaged, Not working) is recorded when it's added, when it's handed out, when it comes back, and whenever someone checks it. Photos can go with every record, so you can see what it looked like before and after. Anything returned damaged moves to repair automatically.
- **Activity**: a running log of everything anyone has done, including sign-ins.
- **Logins** with three levels of access:

| Access | For | Can do |
| --- | --- | --- |
| Administrator | CEO | Everything, plus add people, reset passwords and switch logins off |
| Equipment manager | The person in charge of equipment | Add and edit equipment, check items out and back in, record condition, add photos |
| View only | COO | See every page and download the lists, but change nothing |

Both lists can be downloaded as spreadsheets (CSV, opens in Excel or Google Sheets).

---

## Putting it online with Railway

This takes about 20 minutes. You need a GitHub account (free) and a Railway account (sign up at railway.com with your GitHub account).

Choose Railway's **Hobby** plan ($5 a month) for the real thing. The Free plan puts the app to sleep when nobody is using it and doesn't allow your own subdomain. The Trial plan works, but it stops after 30 days unless you upgrade. Your data is kept if you upgrade.

### 1. Put the code on GitHub

1. Sign in at github.com, click **+** (top right), then **New repository**.
2. Name it `pixelbloom-equipment`, choose **Private**, and click **Create repository**.
3. On the next page, click **uploading an existing file**.
4. Unzip `pixelbloom-equipment.zip` on your computer, open the folder, select everything inside it, and drag it into the GitHub page. Make sure the `src`, `views` and `public` folders are included.
5. Click **Commit changes**.

**Already made the repository for Render?** Upload the new files the same way. Files with the same name are replaced. Then open `render.yaml` in the repository, click the bin icon to delete it, and commit.

### 2. Create the database and the app on Railway

1. Sign in at railway.com and click **New Project**. Choose **Database**, then **PostgreSQL**. A box called **Postgres** appears on the project screen.
2. In the same project, click **+ Create** (or **+ New**), choose **GitHub Repo**, and pick `pixelbloom-equipment`. If Railway asks, allow it to see that repository. A second box appears and starts building.
3. The first build may fail or crash. That's expected, because the app doesn't have its settings yet.

### 3. Add the app's settings

1. Click the app's box (not Postgres), open **Variables**, and click **Raw Editor**.
2. Paste this, then change the last three lines to your own name, email and a strong password (at least 8 characters):

   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   NODE_ENV=production
   APP_TIMEZONE=Africa/Accra
   ADMIN_NAME=Your name
   ADMIN_EMAIL=you@pixelbloom.com
   ADMIN_PASSWORD=choose-a-strong-password
   ```

   Copy the first line exactly. It tells the app to use the Postgres database. If your database box has a name other than **Postgres**, put that name in place of `Postgres`.
3. Save the variables. When Railway shows changes waiting to be applied, click **Deploy**.

### 4. Choose the region (recommended)

Click each box in turn (the app and Postgres), open **Settings**, find **Region**, and choose **EU West (Amsterdam)**. It's Railway's closest region to Ghana. Do this before adding any equipment, because moving the database later takes it offline while it moves.

### 5. Open the app

1. In the app's box, go to **Settings**, then **Networking**, and click **Generate Domain**. If Railway asks for a port, choose the one it suggests.
2. Open the address it gives you (something like `https://pixelbloom-equipment-production.up.railway.app`) and sign in with the email and password from step 3.
3. Back in Railway, open the app's **Variables** and delete `ADMIN_PASSWORD`. It's only used the very first time. You can change your password any time from the menu under your initials in the app.

### 6. Two more settings worth turning on

- **Health check:** in the app's **Settings**, under **Deploy**, set **Healthcheck Path** to `/healthz`. Railway then waits until a new version is working before switching to it.
- **Backups:** open the **Postgres** box, go to the **Backups** tab, and add a **Daily** and a **Weekly** schedule, if your plan offers it.

### 7. Use your own subdomain (for example `equipment.pixelbloom.com`)

1. In the app's box, go to **Settings**, find **Public Networking**, and click **+ Custom Domain**.
2. Type the subdomain you want, for example `equipment.pixelbloom.com`.
3. Railway shows **two** records: a **CNAME** and a **TXT**. Sign in to wherever your domain's DNS is managed (your domain registrar, cPanel or Cloudflare) and add both exactly as Railway shows them. The domain won't work with only one of them.
4. Wait for a green tick next to the domain in Railway. It's often a few minutes, but DNS changes can take up to 72 hours. Railway then sets up HTTPS (the padlock) automatically, usually within an hour.

**If you use Cloudflare** with the orange cloud (proxy) switched on, set Cloudflare's **SSL/TLS** mode to **Full**. Don't use **Full (strict)**, which doesn't work with Railway.

### 8. Give your team their logins

1. Sign in, open **People** in the top menu, and click **Add a person**.
2. For the person in charge of equipment: choose **Equipment manager**.
3. For your COO: choose **View only**.
4. Click **Suggest a password** (or type one) and share the email, temporary password and web address with each person privately. The first time they sign in, they'll be asked to choose their own password.

If someone forgets their password, open **People**, click **Edit** next to their name, and reset it. If someone leaves, untick **Login is switched on**; their history stays.

---

## Day-to-day use

**Adding equipment.** Equipment, then Add equipment. Take a photo of the whole item and any marks it already has. Leave the asset tag blank to get the next PB number, then write it on the item or print a label for it.

**Someone takes equipment.** Check out equipment (bottom of the screen on a phone). Enter their name and phone, the project, and when it's due back. Tick each item, check its condition, and take a photo of everything laid out before it leaves.

**Equipment comes back.** Open the checkout from the overview and press Receive back. Untick anything that hasn't come back yet. Look over each item, set its condition, and add a note and photo if something is wrong. Damaged items go to repair and can't be checked out until someone presses Back from repair.

**Checking on things.** The overview shows what's out, what's overdue, what needs repair and the latest activity. Activity shows the full history, and you can filter it by person.

---

## Costs and limits

On Railway's Hobby plan you pay $5 a month, and that includes $5 of usage. You only pay more if the app uses more than that in a month. Usage is charged at about $10 per GB of memory per month, $20 per CPU per month and $0.15 per GB of storage per month.

This app and its database are small and sit mostly idle, so they should stay close to the included $5. Railway bills by actual use, though, so check the usage page in Railway after the first week or two. Railway also lets you set a spending limit in its usage settings.

Photos are shrunk to about 200 to 400 KB each before they're stored, so 1 GB holds a few thousand photos. The Hobby plan allows up to 5 GB of storage for the database.

**Backups.** Turn on the Postgres backup schedules described in step 6. You can also download both lists as CSV files at any time from the menu under your initials.

---

## For a developer

- Node.js 20 or newer, Express, EJS templates, PostgreSQL. Photos are resized with `sharp` and stored in the database, so there's nothing else to host.
- The database tables are created automatically on start (`src/schema.sql`; every statement is safe to rerun).
- Railway builds it with its default builder (Railpack), which detects Node from `package.json` and `.node-version`, runs `npm ci`, and starts it with `npm start`. There's deliberately no `railway.json`: Railway has deprecated those files and new services can't use them, so the few settings live in the Railway dashboard instead (steps 3 to 6 above).
- It also runs anywhere else that gives it a `DATABASE_URL` and a `PORT`, such as Render, Fly.io or a plain server.
- On start it waits up to a minute for the database, so it copes with the database starting more slowly than the app on a first deploy.
- To run it on your own computer: copy `.env.example` to `.env`, fill it in, create the database, then run `npm install` and `npm run dev`. Open http://localhost:3000.

| Setting | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. On Railway: `${{Postgres.DATABASE_URL}}` |
| `SESSION_SECRET` | Optional. Signs login cookies. If it isn't set, one is generated on first start and kept in the database |
| `APP_TIMEZONE` | Time zone for dates and due times, default `Africa/Accra` |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used once, to create the first administrator when there are no users yet |
| `ADMIN_TITLE` | Job title for that first administrator, default `CEO` |
| `ASSET_TAG_PREFIX` | Prefix for automatic asset tags, default `PB` |
| `DATABASE_SSL` | Set to `true` to force SSL. It switches on automatically for Railway's public database addresses (`*.rlwy.net`) |

Security: passwords are hashed with bcrypt, sign-in attempts are rate-limited, sessions are stored in the database with secure, HTTP-only cookies, forms from other websites are rejected, and the database is only reachable inside Railway's private network unless you choose to expose it.
