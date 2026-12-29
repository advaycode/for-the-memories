# Turn the forum on (about 5 minutes, free)

The forum and all the forms save to one Google Sheet that you own.

1. Go to https://sheets.new and name the sheet `PSA website`.
2. In the sheet: **Extensions > Apps Script**. Delete what is there and paste in all of `backend/Code.gs`. Save.
3. In the function menu at the top choose `setup`, press **Run**, and approve the permission request. New tabs appear in the sheet.
4. **Deploy > New deployment > Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Press **Deploy**.
5. Copy the web app address (it ends in `/exec`) and paste it into `docs/config.js` as `api`.

If you change `Code.gs` later: **Deploy > Manage deployments > Edit > New version**. A plain save does not update the live site.

## Running it

| Tab | What is in it |
|---|---|
| Posts | Every forum post and reply |
| Pledges | Habits people picked |
| Feedback | Ratings and comments about the film |
| Messages | People who wrote to you, with their email |
| Blocked words | Add a word on its own row and posts with it wait for you |

- **Hide a post:** change its `Status` from `LIVE` to `HIDDEN`.
- **Approve a held post:** change `REVIEW` to `LIVE`. The `Why held` column says why it waited.
- Posts with links, emails, phone numbers or blocked words are held. So is any post that 3 different browsers report.
- **Check every post before it shows:** set `APPROVE_FIRST = true` at the top of `Code.gs`, then deploy a new version.
- **Get an email when something arrives:** in the sheet, **Tools > Notification settings**.

Keep the Sheet private. The Messages tab has people's email addresses in it.
