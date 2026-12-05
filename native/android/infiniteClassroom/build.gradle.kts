plugins {
  id("com.android.application")
}

android {
  namespace = "com.evercraft.infiniteclassroom"
  compileSdk = 36

  defaultConfig {
    applicationId = "com.evercraft.infiniteclassroom"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0.0"
  }

  buildTypes {
    release {
      isMinifyEnabled = false
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/assets").get().asFile)
}

val syncOwnedWebApp by tasks.registering(Sync::class) {
  from(rootProject.layout.projectDirectory.dir("../../public/apps/infinite-classroom/play"))
  into(layout.buildDirectory.dir("generated/assets/www"))
  exclude("sw.js", "manifest.webmanifest")
}

tasks.named("preBuild").configure {
  dependsOn(syncOwnedWebApp)
}
