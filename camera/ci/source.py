# Источник приложений для SideStore/AltStore: SideStore сам видит новые версии.
import json, os, sys, datetime
ipa, ver, build, repo = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
base = f"https://github.com/{repo}/releases/download/camera"
src = {
  "name": "SUM Камера",
  "identifier": "com.sum.camera.source",
  "subtitle": "Ручная фотокамера для iPhone",
  "website": f"https://github.com/{repo}/tree/main/camera",
  "apps": [{
    "name": "SUM Камера",
    "bundleIdentifier": "com.sum.camera",
    "developerName": "SUM",
    "subtitle": "Ручные выдержка, ISO, ББ, фокус, RAW",
    "localizedDescription": "Ручная фотокамера: выдержка, ISO, баланс белого, фокус с пикингом и лупой, объективы, ProRAW/RAW/HEIF/JPEG, 48 Мп, гистограмма, зебра, брекетинг.",
    "iconURL": f"https://raw.githubusercontent.com/{repo}/main/camera/icon.png",
    "tintColor": "FFCC00",
    "category": "photo-video",
    "screenshotURLs": [],
    "versions": [{
      "version": ver,
      "buildVersion": build,
      "date": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
      "size": os.path.getsize(ipa),
      "downloadURL": f"{base}/SUMCamera.ipa",
      "minOSVersion": "17.0",
    }],
    "appPermissions": {"entitlements": [], "privacy": {
      "NSCameraUsageDescription": "Камера нужна, чтобы снимать фото.",
      "NSPhotoLibraryAddUsageDescription": "Снимки сохраняются в «Фото»."}},
  }],
  "news": [],
}
json.dump(src, open("source.json", "w"), ensure_ascii=False, indent=1)
