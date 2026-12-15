package com.cadernomq.app.beta

internal class StagingProject private constructor(val ref: String, val publishableKey: String) {
    val origin = "https://$ref.supabase.co"

    fun api() = SupabaseApi(origin, publishableKey, setOf(origin))

    companion object {
        private val projectRef = Regex("[a-z0-9]{20}")
        private val publicKey = Regex("sb_publishable_[a-zA-Z0-9_-]+")

        fun parse(ref: String, key: String): StagingProject? {
            val cleanRef = ref.trim()
            val cleanKey = key.trim()
            if (cleanRef == BuildConfig.PRODUCTION_SUPABASE_PROJECT_REF ||
                !projectRef.matches(cleanRef) || !publicKey.matches(cleanKey)
            ) return null
            return StagingProject(cleanRef, cleanKey)
        }
    }
}
