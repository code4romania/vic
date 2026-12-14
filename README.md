# mobile-notice

`notice.json` on this branch is read by the VIC mobile app 1.0.21+ (and the 1.0.19 / 1.0.20 store
builds after their over-the-air update) at launch and when it returns to the foreground, at most
every 30 minutes. A change here reaches the apps within minutes (GitHub caches raw files ~5 minutes);
no build, no deploy.

Fields (all optional):

- `id`: change it for every new message; a user who taps "Later" does not see that id again.
- `title`, `message`, `button`: `{ "ro": "...", "en": "..." }`. No `message`: no banner.
- `url`: where the button goes; defaults to the app's store page.
- `dismissible`: `false` hides "Later". Default `true`.
- `showBelow`: only apps below this version see the banner, e.g. `"2.0.0"`.
- `blockBelow`: apps below this version get the "Update required" screen instead of the app.

Example, the launch of VIC 2.0:

```json
{
  "id": "vic-2-launch",
  "title": { "ro": "VIC 2.0 a apărut", "en": "VIC 2.0 is out" },
  "message": {
    "ro": "Instalează versiunea nouă din magazin. Versiunea aceasta va înceta să funcționeze curând.",
    "en": "Install the new version from the store. This version will stop working soon."
  },
  "button": { "ro": "Actualizează", "en": "Update" },
  "showBelow": "2.0.0"
}
```

Validate before pushing: `python3 -m json.tool notice.json`. A file that does not parse shows nothing.
