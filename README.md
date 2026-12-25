# PaceMates

Walk or run together: **in person** with people near you, or **online** with people anywhere.

- **Events:** in-person meetups (always at a busy public place, on a loop the app plans, between 4:30am and 10pm) and online walks and runs where everyone sets off at the same moment and sees each other's progress live, with cheers and voice calls.
- **Explore:** ready-made routes by category (recommended by others nearby, partner offers, landmarks, nature, shopping streets, quiet roads) with turn-by-turn directions.
- **Social:** a feed of walks and runs, plus **squads** (groups run by a host, open or private, with squad-only events, a leaderboard and history).
- **Compete:** challenges, leaderboards and people.
- **Profile:** journeys, stats, private sign-up answers, safety settings and (for the site owner) reports, inbox, partners, problems and backups.

## Running it

A plain Node.js server (Node 22) with **no dependencies**. Data is kept in a JSON file.

```bash
node server.js
```

Then open http://localhost:3000.

## Settings (environment variables)

| Name | What it does |
|---|---|
| `PORT` | Port to listen on (default 3000). |
| `DATA_DIR` | Folder for saved data, photos, voice clips and backups. On the host this is a persistent disk. |
| `PUBLIC_URL` | The site's public address, used in emails and links. |
| `ADMIN_USER_IDS` | Comma-separated account ids of the site owner(s). |
| `GOOGLE_CLIENT_ID` | Turns on "Continue with Google". |
| `RESEND_API_KEY`, `MAIL_FROM` | Turn on real emails (password resets). Until set, reset links are written to the server log. |
| `PACEMATES_DEV` | `1` turns on developer tools such as the movement simulator. Never set this on the live site. |

## Data and backups

- Everything lives in `DATA_DIR/data.json`. A compressed backup is taken every 6 hours (the last 40 are kept in `DATA_DIR/backups/`), and the site owner can download one from Profile.
- If the data file can't be read, the server recovers from the newest good copy, or refuses to start, so nothing is ever overwritten with an empty database.
- Private data (`data.json`, photos, voice clips, backups) is never committed to the repository: see `.gitignore`.

## Deploying

The live site runs on Railway from the `Dockerfile`, with a persistent volume mounted at `/data`.
