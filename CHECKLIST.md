# mind palace — checklist

## get it online
- [ ] GitHub → New repository → name `mind-palace` → empty, no README → create
- [ ] upload this folder's files into it (or tell Claude the repo exists and it pushes them)
- [ ] Cloudflare → Workers & Pages → Create → Import a repository → pick `mind-palace` → Deploy
- [ ] open https://mind-palace.trinityl-lester.workers.dev and check it loads
- [ ] carry your saved stuff over: on each computer/phone you used the old room on, open trinitylester…/room-q7x4.html → download backup → on mind palace: 2 · image feed → bottom → restore
- [ ] once restored everywhere: delete room-q7x4.html from the portfolio

## the name + domain (tomorrow)
- [ ] note: ".mindpalace" and ".palace" aren't real domain endings, so trinity.mindpalace / trinity.mind.palace can't exist as typed
- [ ] what works: buy ONE domain (e.g. mindpalace.studio, mindpalace.art, mindpalace.page — check which are free) and every room becomes a subdomain: trinity.mindpalace.studio
- [ ] check availability + price in Cloudflare → Domain Registration → Register
- [ ] attach it: Workers & Pages → mind-palace → Settings → Domains & Routes → Add → Custom domain
- [ ] decide when it stops being private: delete the two `robots` lines in index.html and robots.txt

## built so far (nov 1)
- [x] the four steps as the menu: remembering · engaging · creating · sharing
- [x] opening page: a wall of your words, pictures, colors, ideas, "now" (rocks hold the empty places)
- [x] inspiration list: columns across the whole page, words open on wikipedia, hover shows a picture, "need a start?" words
- [x] pure art: favorite artists' real work from museums + links out (official site / foundation, wikipedia, galleries) + recommended artists
- [x] real image search: explains why (AI images in search), save real photos from any link
- [x] image feed: everything saved, newest / oldest / mixed up, add an image from outside
- [x] split screen: roll the dice on each side
- [x] color picker: any saved picture, search for something specific
- [x] obliterate: pixelate, blur, burn, smear with water, pour, scratch, undo, save to feed, download
- [x] color bank: every color, full page, no gaps, pop-up for each
- [x] idea board: connect a list + a color combination to each idea
- [x] order of operations: lists filling the page, check off, reorder
- [x] what did you make: room name, I am an artist / not, instagram link, now listening/watching/reading, progress posts

## next (ideas to play with)
- [ ] save to the cloud instead of only this browser, so it follows you between devices (and so other people can have their own rooms, name.mindpalace.whatever)
- [ ] a real public view of "what did you make" for other people to visit
- [ ] instagram: a real connection needs Meta's app review; for now it's a link
- [ ] more real-image sources (Flickr Commons, Library of Congress, old internet archives: the tumblr feeling)
- [ ] obliterate: tearing, fire that spreads, layering two pictures

## nov 5: simplified
- [x] images: pure art + pure images in one page, one search bar, the feed comes from the inspiration list
- [x] image feed + obliterate pages removed (obliterate's tools are in splitscreen; saved pictures are under images → saved)
- [x] garden in the left column, flowers 2 x 2 grid squares, more detailed ascii, colors picked on the idea card
- [x] profile: save code + a box to post; "see your room as a visitor" preview
- [ ] progress tracker is put away (its goals are still saved): bring it back inside order of operations later
- [ ] notes page put away (notes still saved in backups)
- [ ] rooms going public: a real address for each room's archive (name.mindpalace.whatever), posts only, lists + plants private

## dec 14: just the grid
- [x] home is only the grid + the floating cloud; the room's name at the top is gone
- [x] menu: one grid square per page with an icon (no step numbers, no white cloud), everything lined up on the grid
- [x] the star moved out of the bottom-right corner into the menu column
- [x] put away: blog, profile, visitor's view, splitscreen, idea board + garden (data kept)
- [x] "inspiration list" is now "your list"
- [ ] improve each page so it's a tool that actually helps
- [ ] order of operations needs work
- [ ] backup / restore buttons lived on the profile: give them a new home if needed

## dec 14 (later): grid paper
- [x] no name at the top; menu starts at the top, stacked; empty square, then the star
- [x] the grid moves with the page and the page settles on its lines; everything on the grid (grid.css), no clouds, no "next" line
- [x] your list + images: small white "add something" / "search" bar, list in white cells
- [x] images: no word cloud, pictures show up as each word comes back (faster)
- [x] library: pages never cut off; − fit +, pinch, ctrl + scroll, drag
- [x] color picker: sort saved pictures by color; picked colors one per square
- [x] color bank: in the page, by hue
- [x] new: goals, fitness, grids (chalk palette)
- [ ] library: sticky notes on PDF pages + a "your notes" list
- [ ] order of operations needs work
- [ ] fitness: put the real plan in
