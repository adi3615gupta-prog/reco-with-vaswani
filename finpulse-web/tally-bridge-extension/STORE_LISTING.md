# Chrome Web Store: FinPulse Tally Bridge

Upload: `finpulse-web/public/finpulse-tally-bridge.zip` (rebuild with `python scripts/zip_tally_bridge.py` after any change to this folder, and raise `version` in manifest.json first).

## Steps (done by the account owner)
1. Open https://chrome.google.com/webstore/devconsole, sign in, pay the one-time USD 5 developer fee.
2. New item → upload the zip.
3. Fill the fields below, add screenshots (1280x800) of finpulse.co.in Tally Direct Import showing "Connected".
4. Submit for review. After approval, put the store link on the website (WebLanding "Tally Bridge" section).

## Listing
- **Name:** FinPulse Tally Bridge
- **Category:** Productivity
- **Short description:** Connects finpulse.co.in to TallyPrime on your own computer. Nothing is sent anywhere else.
- **Detailed description:**
  FinPulse Tally Bridge lets the Audit with Vaswani tools on finpulse.co.in read and post data to TallyPrime running on the same computer (TallyPrime as Server, port 9000).
  Browsers do not let a website reach programs on your computer directly; this extension passes those requests and nothing else.
  - Works only on finpulse.co.in
  - Talks only to localhost (your own TallyPrime)
  - Stores nothing and sends nothing to FinPulse or anyone else
- **Privacy policy URL:** https://www.finpulse.co.in/privacy.html

## Privacy practices tab
- **Single purpose:** Connect finpulse.co.in to TallyPrime running on the user's own computer.
- **host_permissions (http://localhost/*, http://127.0.0.1/*):** TallyPrime's XML server listens on localhost (port 9000); the extension forwards the website's Tally XML requests there.
- **Content script on finpulse.co.in:** receives the page's Tally requests (window.postMessage) and returns Tally's replies.
- **Remote code:** none.
- **Data usage:** the extension does not collect or transmit user data. Tally replies go only to the finpulse.co.in tab that asked.
