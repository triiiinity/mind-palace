# + studio blog project

A studio blog for artists: share what you're working on (pictures, words, now listening / watching / reading, colors, how an idea is growing), with a research room behind it in four steps of making something.
The menu runs down the left column, one grid square per page, stacked, each with its own little drawing (hover for the name).
Under it: one empty square, then the star (today's horoscope).

- **home** — just the grid and everything you've gathered floating in the middle
- **collection** — your things: upload a photo of something on a white background; it's cut out and made into a 48 x 48 pixel picture, each in a 3 x 3 square. pixel / photo, roll, drag into your own order, titles, dates, tags
- **list** — your own list: artists, places, things
- **images** — one search bar, one feed of real art + real photographs, built from your list
- **library** — your PDFs; pinch, ctrl + scroll or − fit + to zoom, drag to look around
- **color picker** — the color squares at the top show only your saved pictures with that color in them
- **color bank** — every color in its own grid square; roll, or by hue
- **order of operations** — lists
- **goals** — your goals, a square for every day you worked on one
- **fitness** — steps (a square = 1,000), your habits, the month, your plan
- **grids** — plan a grid piece: the canvas in inches, how many across and up, tap squares to fill them with your chalks (CHALKS in room.js, in the order they sit in the box)

**The grid is the paper** (grid.css): it moves with the page, and everything sits in its squares.
When you stop scrolling, the page settles onto the nearest line so the menu lines up.

Put away for now (the code is still in room.js and everything saved stays saved; old links go to the nearest page):
blog, profile, the visitor's view, splitscreen, idea board (and the garden that grows from it).

A little line at the bottom of each page walks the whole way through, start to finish.
The garden lives in the left column under the menu: every idea is a flower exactly 2 x 2 grid squares.

Every idea on the idea board is an ascii plant: connect it to a list on order of operations and each
step checked off waters it (seed → sprout → seedling → bud → flower → ready to harvest). Forgotten
ideas get thirsty and shrink. The plants follow you along the bottom of every page.

The grid is the theme: click any empty white space and it shows through. The cursor drops gray plus signs.

It points people off the site toward real things: museum collections, official sites and foundations,
Wikipedia, and credited real photographs instead of AI-generated image search results.

## the files
- `index.html` — the page (the opening page is the wall of everything you've gathered)
- `room.js` — every page of the room
- `room-data.js` — starting lists in plain text: artists, lineages, nature words, your room's name, "now" list, starting lists, inspiration prompts
- `room.css` — the room's look; `style.css` — the base look (copied from the portfolio, change freely)
- `base.js` — the + at the top, the left menu (MENU), the grid on click (GRID_SIZE), the plus cursor (PLUS_CURSOR), the picture viewer, and `PORTFOLIO` (where your own work on the profile comes from)
- `vendor/pdfjs/` — the PDF reader (pdf.js 4.10, Mozilla, Apache license), kept here so the library doesn't depend on another site
- `wrangler.jsonc` — tells Cloudflare to serve this folder

Everything added on the page is saved in the browser you used. "backup" / "restore" at the bottom of the image feed moves it between computers.

## on Cloudflare
Workers & Pages → Create → Import a repository → `mind-palace` → Deploy. Every push to GitHub redeploys.
Live at https://mind-palace.trinityl-lester.workers.dev until it has its own domain.

See CHECKLIST.md for what's next.
