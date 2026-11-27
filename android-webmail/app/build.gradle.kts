plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signature : les secrets (chemin du keystore, mots de passe) vivent dans
// ~/.gradle/gradle.properties, jamais dans le projet. S'ils sont absents,
// l'APK release sort simplement non signé.
val keystoreFile = providers.gradleProperty("webmailKeystoreFile").orNull
val keystoreStorePassword = providers.gradleProperty("webmailKeystoreStorePassword").orNull
val keystoreAlias = providers.gradleProperty("webmailKeystoreAlias").orNull
val keystoreKeyPassword = providers.gradleProperty("webmailKeystoreKeyPassword").orNull
val hasKeystore = !keystoreFile.isNullOrBlank() &&
    !keystoreStorePassword.isNullOrBlank() &&
    !keystoreAlias.isNullOrBlank() &&
    !keystoreKeyPassword.isNullOrBlank()

android {
    namespace = "com.thibo.webmailunicaen"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.thibo.webmailunicaen"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "1.1"
        resourceConfigurations += listOf("fr")
        buildConfigField("String", "WEBMAIL_URL", "\"https://webmail.unicaen.fr/\"")
        buildConfigField("String", "MOCK_CREDENTIALS", "\"\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (hasKeystore) {
            create("release") {
                storeFile = file(keystoreFile!!)
                storePassword = keystoreStorePassword
                keyAlias = keystoreAlias
                keyPassword = keystoreKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        // Variante de test : pointe vers un faux serveur local (page de login
        // + page "grille de codes") pour verifier l'auto-remplissage hors ligne.
        create("mock") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".mock"
            versionNameSuffix = "-mock"
            buildConfigField("String", "WEBMAIL_URL", "\"http://10.0.2.2:8099/login.html\"")
            buildConfigField("String", "MOCK_CREDENTIALS", "\"testuser:testpass\"")
            matchingFallbacks += listOf("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/DEPENDENCIES")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha07")
    // Extraction de texte des PDF de grille (aucune API Android native pour cela).
    implementation("com.tom-roush:pdfbox-android:2.0.27.0")
    testImplementation("junit:junit:4.13.2")
}
