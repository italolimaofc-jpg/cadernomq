package com.cadernomq.app.beta

import android.content.Context
import org.json.JSONObject

internal class ProgressStore(context: Context) {
    private val preferences = context.getSharedPreferences("demo_study", Context.MODE_PRIVATE)

    fun load(): StudyProgress {
        val saved = JSONObject(preferences.getString("progress", null) ?: "{}")
        val ratings = saved.optJSONObject("ratings") ?: JSONObject()
        return StudyProgress(
            lastDeckId = saved.optString("lastDeck").ifBlank { null },
            ratings = buildMap {
                for (cardId in ratings.keys()) {
                    Rating.entries.firstOrNull { it.name == ratings.optString(cardId) }
                        ?.let { put(cardId, it) }
                }
            },
        )
    }

    fun save(progress: StudyProgress): Boolean {
        val ratings = JSONObject()
        progress.ratings.forEach { (id, rating) -> ratings.put(id, rating.name) }
        val saved = JSONObject()
            .put("lastDeck", progress.lastDeckId)
            .put("ratings", ratings)
        return preferences.edit().putString("progress", saved.toString()).commit()
    }
}
