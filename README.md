# SkillBridge

A student-to-student skill exchange platform. HTML, CSS and JavaScript frontend; Node.js, Express and SQLite backend.

## Run it on Windows

1. Install the **LTS** version of Node.js from https://nodejs.org (keep the default options). Version 22.13 or newer also works.
2. Right-click the ZIP, choose **Extract All**, and open the extracted `skillbridge` folder (the one containing `server.js`).
3. Click the address bar of that window, type `cmd` and press Enter. A black Command Prompt opens in this folder.
4. Type `npm install` and press Enter. This needs internet, only the first time.
5. Type `npm start` and press Enter.
6. Open http://localhost:3000 in your browser. Keep the black window open while using the site. Press Ctrl+C to stop.

## Make yourself the admin

Register on the website first. Then open a second Command Prompt in the same folder and run:

    npm run admin -- you@example.com

Refresh the page and an **Admin** link appears.

## Try it with two students

Use a normal window and a private (Incognito) window, and register a different student in each. Add a teaching skill to one, then search for it from the other.

## Run the tests

Run `npm test`. It uses a temporary database and port 3999. You should see `pass 1` and `fail 0`.

## Files

| File | What it does |
|---|---|
| `server.js` | All backend routes and security checks |
| `db.js` | Database tables |
| `public/` | The web pages, styles and browser code |
| `app.test.js` | End-to-end test of the main features |
| `skillbridge.db` | Your data, created on first start. Delete it to start fresh |

## Security

Passwords are bcrypt hashes. Login sessions last 7 days in an HttpOnly cookie. Uploads must be real-looking PDFs up to 5 MB, and only logged-in users can download them. Five wrong logins lock that email for 15 minutes.

## Limitations

- Password recovery is manual: an admin issues a temporary password. There is no email reset. A forgotten admin password cannot be reset from the site.
- Messages refresh every 4 seconds; they are not instant, and there are no notifications.
- Study groups have members but no group chat.
- The PDF check looks at the file name and header. It is not a virus scan.
- It runs on your computer only. Putting it online would need HTTPS, a `Secure` cookie, hosting and more hardening.

## If something goes wrong

- `npm is not recognized`: restart the computer after installing Node.js.
- `npm.ps1 cannot be loaded`: use Command Prompt, not PowerShell.
- `node:sqlite` error: your Node.js is too old. Install the current LTS.
- `ExperimentalWarning: SQLite`: harmless on Node 22.
- Port already in use: run `set PORT=3001` then `npm start`, and open port 3001.
