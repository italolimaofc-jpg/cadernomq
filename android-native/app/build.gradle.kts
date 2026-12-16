import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application") version "8.13.0"
    id("org.jetbrains.kotlin.android") version "2.2.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.21"
    id("org.jetbrains.kotlin.plugin.serialization") version "2.2.21"
}

// Use the same public configuration that Vite reads for the website.
val websiteEnv = providers.fileContents(layout.projectDirectory.file("../../.env")).asText.get()
    .lineSequence()
    .mapNotNull { line ->
        val (name, value) = line.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
        name.trim() to value.trim().removeSurrounding("\"")
    }.toMap()
val productionUrl = websiteEnv.getValue("VITE_SUPABASE_URL").trimEnd('/')
val productionKey = websiteEnv.getValue("VITE_SUPABASE_PUBLISHABLE_KEY")
val productionProjectId = websiteEnv.getValue("VITE_SUPABASE_PROJECT_ID")
val stagingProjectId = providers.gradleProperty("cadernoPkceStageProjectRef").orElse("").get().trim()
val stagingKey = providers.gradleProperty("cadernoPkceStagePublishableKey")
    .orElse(providers.environmentVariable("CADERNO_PKCE_STAGE_PUBLISHABLE_KEY"))
    .orElse("").get().trim()
val stageSetup = providers.gradleProperty("cadernoPkceStageSetup").orNull == "true"
val staging = stageSetup || stagingProjectId.isNotEmpty()
val pilot = providers.gradleProperty("cadernoPkcePilot").orNull == "true"
val localStudyAddress = providers.gradleProperty("cadernoLocalStudyAddress").orElse("127.0.0.1").get()
require(localStudyAddress in setOf("127.0.0.1", "10.0.2.2"))
val localStudyPort = providers.gradleProperty("cadernoLocalStudyPort").orNull?.toInt()
require(localStudyPort == null || (localStudyPort in 1024..65535 && !staging && !pilot))
require(!pilot || !staging) { "Selecione apenas piloto ou homologação." }
val browserPkce = staging || pilot
val callbackScheme = if (pilot) "com.cadernomq.app.beta.piloto" else "com.cadernomq.app.beta.hml"
require(!stageSetup || (stagingProjectId.isEmpty() && stagingKey.isEmpty())) {
    "No APK configurável, informe o projeto e a chave pública somente no aparelho."
}
require(stagingProjectId.isNotEmpty() == stagingKey.isNotEmpty()) { "Informe a referência e a chave pública de homologação juntas." }
require(!staging || (stagingProjectId != productionProjectId && stagingKey != productionKey)) {
    "Use um projeto e uma chave pública de homologação separados do site publicado."
}
val supabaseProjectId = if (staging) stagingProjectId else productionProjectId
val supabaseUrl = when {
    localStudyPort != null -> "http://$localStudyAddress:$localStudyPort"
    stageSetup -> ""
    staging -> "https://$supabaseProjectId.supabase.co"
    else -> productionUrl
}
val supabaseCanonicalUrl = if (stageSetup) "" else "https://$supabaseProjectId.supabase.co"
val supabaseKey = when {
    localStudyPort != null -> "caderno-isolado-public"
    staging -> stagingKey
    else -> productionKey
}
val cadernoApplicationId = providers.gradleProperty("cadernoApplicationId").orElse("com.cadernomq.app.beta").get()
val googleWebClientId = providers.gradleProperty("cadernoGoogleWebClientId")
    .orElse(providers.environmentVariable("CADERNO_GOOGLE_WEB_CLIENT_ID"))
    .orElse("").get().trim()
require(localStudyPort != null || stageSetup || supabaseUrl.matches(Regex("https://[a-zA-Z0-9.-]+")))
require(localStudyPort != null || stageSetup || supabaseKey.matches(Regex("sb_publishable_[a-zA-Z0-9_-]+")))
require(stageSetup || supabaseProjectId.matches(Regex("[a-z0-9]{20}")))
require(cadernoApplicationId in setOf("com.cadernomq.app.beta", "com.cadernomq.app"))
require(!browserPkce || googleWebClientId.isEmpty()) {
    "No build PKCE, configure o cliente Web Google no Supabase correspondente."
}
require(googleWebClientId.isEmpty() || googleWebClientId.matches(Regex("[0-9]+-[a-zA-Z0-9_-]+\\.apps\\.googleusercontent\\.com"))) {
    "Informe o OAuth Client ID Web em cadernoGoogleWebClientId."
}

android {
    namespace = "com.cadernomq.app.beta"
    compileSdk = 36

    defaultConfig {
        applicationId = when {
            localStudyPort != null -> "com.cadernomq.app.beta.local"
            browserPkce -> callbackScheme
            else -> cadernoApplicationId
        }
        minSdk = 23
        targetSdk = 36
        versionCode = 10
        versionName = "0.9.1"
        buildConfigField("String", "SUPABASE_URL", "\"$supabaseUrl\"")
        buildConfigField("String", "SUPABASE_PUBLISHABLE_KEY", "\"$supabaseKey\"")
        buildConfigField("String", "SUPABASE_CANONICAL_URL", "\"$supabaseCanonicalUrl\"")
        buildConfigField("String", "PRODUCTION_SUPABASE_PROJECT_REF", "\"$productionProjectId\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")
        buildConfigField("boolean", "GOOGLE_PKCE_STAGING", staging.toString())
        buildConfigField("boolean", "PKCE_STAGE_SETUP", stageSetup.toString())
        buildConfigField("boolean", "GOOGLE_BROWSER_PKCE", browserPkce.toString())
        buildConfigField("String", "GOOGLE_CALLBACK_SCHEME", "\"$callbackScheme\"")
        manifestPlaceholders["googleBrowserPkce"] = browserPkce.toString()
        manifestPlaceholders["googleCallbackScheme"] = callbackScheme
        manifestPlaceholders["cadernoAppLabel"] = when {
            pilot -> "Caderno Piloto"
            staging -> "Caderno Homologação"
            localStudyPort != null -> "Caderno Teste Local"
            else -> "@string/app_name"
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

androidComponents {
    beforeVariants(selector().withBuildType("release")) {
        if (localStudyPort != null) it.enable = false
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.0")
    implementation(platform("androidx.compose:compose-bom:2025.10.01"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
    implementation("org.jsoup:jsoup:1.21.2")
    implementation("com.tom-roush:pdfbox-android:2.0.27.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
