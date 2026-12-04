plugins {
    id("com.android.application")
}

// Versionsnummer kommt aus der GitHub-Action (Laufnummer), lokal 1
val buildNumber = (System.getenv("BUILD_NUMBER") ?: "1").toInt()

android {
    namespace = "de.eihsing360.lssleitstelle"
    compileSdk = 36

    defaultConfig {
        applicationId = "de.eihsing360.lssleitstelle"
        minSdk = 26
        targetSdk = 36
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }

    // Signatur aus GitHub-Secrets – immer derselbe Schlüssel, damit Updates sich drüber installieren lassen
    val ksFile = System.getenv("SIGNING_KEYSTORE_FILE")
    signingConfigs {
        if (ksFile != null) {
            create("release") {
                storeFile = file(ksFile)
                storePassword = System.getenv("SIGNING_STORE_PASSWORD")
                keyAlias = System.getenv("SIGNING_KEY_ALIAS")
                keyPassword = System.getenv("SIGNING_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (ksFile != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Das Userscript aus dem Repo-Hauptordner als Fallback in die App packen
val userscriptDir = layout.buildDirectory.dir("generated/userscript").get().asFile
val copyUserscript = tasks.register<Copy>("copyUserscript") {
    from(rootProject.file("../lss-leitstelle.user.js"))
    into(userscriptDir)
}
android.sourceSets.getByName("main").assets.srcDir(userscriptDir)
tasks.named("preBuild") { dependsOn(copyUserscript) }
