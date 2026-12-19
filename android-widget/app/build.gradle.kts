plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "pt.assetmanager.widget"
    compileSdk = 35
    defaultConfig {
        applicationId = "pt.assetmanager.widget"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "1.1"
    }
    // Assinatura fixa, para cada APK novo instalar por cima do anterior sem perder a configuração.
    // A chave NÃO está no repositório (é público): vem de WIDGET_KEYSTORE (caminho; por omissão app/widget.keystore,
    // ignorado pelo git) e WIDGET_KEYSTORE_PASS. No GitHub Actions vêm dos secrets com o mesmo nome.
    val ks = file(System.getenv("WIDGET_KEYSTORE") ?: "widget.keystore")
    val ksPass = System.getenv("WIDGET_KEYSTORE_PASS") ?: ""
    signingConfigs {
        create("fixed") {
            storeFile = ks
            storePassword = ksPass
            keyAlias = "widget"
            keyPassword = ksPass
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            if (ks.exists() && ksPass.isNotEmpty()) signingConfig = signingConfigs.getByName("fixed")   // sem chave: APK sem assinatura (não instala)
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}

android.testOptions.unitTests.isIncludeAndroidResources = true
dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core:1.6.1")
}
