# Repost Cleanup

A Chrome extension that adds a cleanup panel to your own Reposts tab on www.tiktok.com. It presses TikTok's own "Remove repost" button, one video at a time, and only after you approve the exact list.

> **Checked signed in on 2026-12-25:** TikTok's desktop viewer labels the button "Remove repost" on a video you reposted. Version 1.0.0 removed one real repost. Version 1.1.0 moves between videos in a faster way that has only been tested on the mock page, so start with two or three.

## Install

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder inside this project.
4. Open www.tiktok.com, sign in, set the site to English, go to your profile and open **Reposts**. Reload any TikTok tab that was already open.

After changing the code, press the reload arrow on the extension's card, then reload TikTok.

## Use

- **Select**: tick videos, then review them.
- **By Age**: TikTok's site shows no repost dates, so this stays off until you choose a TikTok data export (JSON) that has a repost list with dates. TikTok's published list of export contents doesn't mention reposts, so your export may not have one. Like, share and watch dates are never used. Missing or unclear dates show as Unknown and are skipped. Dates without a time zone that fall close to the cutoff are skipped too.
- **Remove All**: scan first. Until the scan reaches the end, it says "Loaded reposts only".
- **Stop**, or Alt+Shift+S, prevents the next removal. Reloading or closing the tab also ends the run.

A removal counts only when TikTok shows "Repost removed", which it does after its server accepts, and the button then stays on "Repost". Before every click, the address and the link inside the viewer must both match the chosen video. Anything unexpected pauses the run. A video whose button was pressed is never pressed again in that run.

Each removal took about 2 seconds on the mock page. For reposts close together, the extension uses TikTok's own next and previous arrows, so videos in between may play for a moment. For ones more than 5 apart, it closes the video and reopens from the Reposts tab, which is slower. TikTok hides the Reposts tab whenever a video closes; the extension opens it again.

## Privacy

It runs only on www.tiktok.com and asks for no extra permissions. It makes no network requests of its own, apart from the browser showing TikTok's thumbnails, and stores nothing. Export files are read in the page and forgotten when you reload.

## Tests

Needs Node 22+, Chrome and `openssl`. No packages to install.

```bash
npm test
```

The tests load the real extension into a throwaway Chrome with www.tiktok.com pointed at `tests/mock-tiktok.html`. They never reach TikTok. Set `CHROME_PATH` if Chrome isn't in the usual Mac location.

## Check on TikTok

Signed out, on 2026-12-25, these were seen on the real site: the Reposts tab and its tiles, the video viewer, its repost button (labelled "Repost"), the login dialog, how a finished list looks, and the texts "Remove repost" and "Repost removed" in TikTok's own files.

Signed in, the same day: the Profile link matches the open profile, a reposted video's button says "Remove repost", and TikTok shows a "You reposted" tag with no date.

Still to check, with the extension installed:

1. Remove two or three reposts in one run. Are they still gone after a reload?
2. Try Stop during a run.
3. Does the panel stay away from other people's profiles?
4. Does a scan's count look right for your account?
5. Does your data export contain a repost list with dates?
