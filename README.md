# For the memories that matter: PSA website

- `docs/` is the site (plain HTML, CSS and JS, ready for GitHub Pages).
- `docs/config.js` holds the backend address and the crew credits.
- `docs/news.js` is the weekly brain news. Add a story at the top of the list.
- `backend/Code.gs` is the forum and forms backend. Set it up with `backend/SETUP.md`.
- `node dev/server.mjs` previews everything at http://localhost:8274, forum included. Preview posts are not saved.
- `node dev/test-backend.mjs` tests the backend.

`docs/media/film.mp4` was made from `PSA_Video_V8.mp4` and still has the Movavi watermark. Replace that file when there is a clean export:

    ffmpeg -i NEW.mp4 -c:v libx264 -crf 24 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart docs/media/film.mp4
