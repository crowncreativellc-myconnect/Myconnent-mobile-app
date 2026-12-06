# MyKonnect brand kit: "Talk & Shake" logo

Brand colors: Blue `#2563EB` · Teal `#0D9488` · Ink `#0F172A`
On dark backgrounds: Light blue `#60A5FA` · Light teal `#2DD4BF`
Wordmark font: Space Grotesk ("My" Regular, "Konnect" Bold). The SVG and PNG files already have the text turned into shapes, so you don't need the font installed.

## Folders

| Folder | What it's for |
|---|---|
| `logo/` | The logo mark and the full "MyKonnect" logo, as SVG and PNG, in color, white, black and dark-background versions |
| `app-icon-master/` | The 1024 × 1024 app icon (PNG + SVG) that everything else comes from |
| `ios/AppIcon.appiconset/` | Ready to drop into Xcode, with light, dark and tinted versions for iOS 18 |
| `android/res/` | Ready to drop into Android Studio: adaptive icon, round icon, themed (monochrome) icon and all density sizes |
| `android/play-store-icon-512.png` | Icon for the Google Play listing |
| `cross-platform/` | Source images for Expo, React Native and Flutter icon generators |
| `web/` | Favicon, Apple touch icon and PWA manifest icons |

## Updating your app build

**Native iOS (Xcode)**
1. Open `ios/<YourApp>/Images.xcassets` (or `Assets.xcassets`).
2. Delete the existing `AppIcon.appiconset` folder and copy in `ios/AppIcon.appiconset` from this kit.
3. Clean the build folder (Shift + Cmd + K), then build. You need Xcode 14 or later for single-size icons, and Xcode 16 or later for the dark and tinted versions.

**Native Android (Android Studio)**
1. Copy everything in `android/res/` into `android/app/src/main/res/`, replacing the existing files.
2. Delete any old `mipmap-*/ic_launcher*.webp` files, otherwise they clash with the new `.png` files.
3. Check that `AndroidManifest.xml` has `android:icon="@mipmap/ic_launcher"` and `android:roundIcon="@mipmap/ic_launcher_round"`.
4. Uninstall the app from the test device, then reinstall it. Launchers cache old icons.

**Expo**
Copy `cross-platform/` into `assets/`, then update `app.json`:
```json
"icon": "./assets/icon.png",
"splash": { "image": "./assets/splash-icon.png", "backgroundColor": "#FFFFFF" },
"android": {
  "adaptiveIcon": {
    "foregroundImage": "./assets/adaptive-icon-foreground.png",
    "monochromeImage": "./assets/adaptive-icon-monochrome.png",
    "backgroundColor": "#2563EB"
  }
}
```
Then run `npx expo prebuild --clean` (or build with EAS).

**Bare React Native**
Use the iOS and Android steps above.

**Flutter** (with `flutter_launcher_icons`)
```yaml
flutter_launcher_icons:
  android: true
  ios: true
  image_path: "assets/icon.png"
  remove_alpha_ios: true
  adaptive_icon_background: "#2563EB"
  adaptive_icon_foreground: "assets/adaptive-icon-foreground.png"
  adaptive_icon_monochrome: "assets/adaptive-icon-monochrome.png"
```
Then run `dart run flutter_launcher_icons`.

**Web / PWA**
Copy `web/` into your public folder and add this to `<head>`:
```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#2563EB">
```
Then merge `manifest-icons.json` into your `manifest.json`.

## Using the logo
- Leave clear space around the logo at least as wide as one chat bubble's tail.
- Use the white or dark-background versions on dark or busy backgrounds.
- Don't recolor the bubbles one at a time, stretch the logo, or add shadows or gradients.
