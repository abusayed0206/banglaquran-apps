import java.util.Properties
import com.android.build.api.dsl.ApplicationExtension
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val uploadKey = providers.environmentVariable("ANDROID_UPLOAD_KEYSTORE")
val uploadStorePassword = providers.environmentVariable("ANDROID_UPLOAD_STORE_PASSWORD")
val uploadKeyAlias = providers.environmentVariable("ANDROID_UPLOAD_KEY_ALIAS")
val uploadKeyPassword = providers.environmentVariable("ANDROID_UPLOAD_KEY_PASSWORD")
val signingValues = listOf(uploadKey, uploadStorePassword, uploadKeyAlias, uploadKeyPassword)
require(signingValues.none { it.isPresent } || signingValues.all { it.isPresent }) {
    "Set all four Android upload key environment variables to sign a release."
}

extensions.configure<ApplicationExtension> {
    compileSdk = 37
    namespace = "dev.abusayed.quran"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "dev.abusayed.quran"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    if (uploadKey.isPresent) {
        signingConfigs.create("playUpload") {
            storeFile = file(uploadKey.get())
            storePassword = uploadStorePassword.get()
            keyAlias = uploadKeyAlias.get()
            keyPassword = uploadKeyPassword.get()
        }
    }
    // Share one debug key between local and CI builds so an APK from a hosted
    // run installs over a locally built one without uninstalling the app.
    signingConfigs.create("debugStable") {
        storeFile = rootProject.file("keystore/debug.keystore")
        storePassword = "android"
        keyAlias = "androiddebugkey"
        keyPassword = "android"
    }
    buildTypes {
        getByName("debug") {
            // Installs beside the Play version, which is signed with another key.
            applicationIdSuffix = ".debug"
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debugStable")
        }
        getByName("release") {
            signingConfigs.findByName("playUpload")?.let { signingConfig = it }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // F-Droid rejects the dependency list that is encrypted for Google.
    dependenciesInfo {
        includeInApk = false
    }
    // F-Droid asks for compressed native libraries, which makes the APK smaller to download.
    packaging {
        jniLibs.useLegacyPackaging = true
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.activity:activity-ktx:1.13.0")
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}

apply(from = file("tauri.build.gradle.kts"))
