# Evercraft owned Android builds

This directory packages the canonical owned web applications as two separate offline-first Android applications.

| Product | Module | Application ID |
|---|---|---|
| EverNest Atlas | `:evernestAtlas` | `com.evercraft.evernestatlas` |
| Infinite Classroom | `:infiniteClassroom` | `com.evercraft.infiniteclassroom` |

The Gradle build copies each product's canonical public source into its own Android asset bundle. Neither app declares Internet permission. No analytics SDK, ad SDK, remote runtime, or Base44 dependency is included.

## Reproducible unsigned bundles

From `native/android` with JDK 17, Android SDK 36, Gradle 9.6, and AGP 9.4:

```bash
gradle :evernestAtlas:bundleRelease :infiniteClassroom:bundleRelease
```

Expected artifacts:

- `evernestAtlas/build/outputs/bundle/release/evernestAtlas-release.aab`
- `infiniteClassroom/build/outputs/bundle/release/infiniteClassroom-release.aab`

These are unsigned build artifacts. Google Play upload requires founder-controlled signing configuration, Play App Signing enrollment, store metadata, policy declarations, and device acceptance. Credentials must never be committed.
