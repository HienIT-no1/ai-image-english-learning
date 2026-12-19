package com.example.englishlearningapp.data.local

import android.content.Context
import com.example.englishlearningapp.data.model.TopicOrderDraft
import org.json.JSONArray

/** Session, per-account API cache and retry requests. PostgreSQL owns learning results. */
class LearningStore(private val context: Context) {
    private val sessionPrefs = context.getSharedPreferences("learning_demo", Context.MODE_PRIVATE)
    val userId: Long? get() = sessionPrefs.getLong("active_user_id", 0).takeIf { it > 0 }
    private val prefs get() = context.getSharedPreferences("learning_user_${userId ?: "guest"}", Context.MODE_PRIVATE)

    fun topicOrderDraft(topicId: Long): TopicOrderDraft? {
        val clientOrderId = prefs.getString("checkout_client_$topicId", null) ?: return null
        return TopicOrderDraft(clientOrderId, prefs.getString("checkout_ref_$topicId", null))
    }

    fun saveTopicOrderDraft(topicId: Long, draft: TopicOrderDraft?) {
        prefs.edit()
            .putString("checkout_client_$topicId", draft?.clientOrderId)
            .putString("checkout_ref_$topicId", draft?.orderRef)
            .apply()
    }

    fun activateUser(user: com.example.englishlearningapp.data.model.UserDto, adoptLegacy: Boolean = false) {
        val id = requireNotNull(user.userId)
        require(id > 0)
        val migrate = adoptLegacy && userId == null && !sessionPrefs.contains("legacy_owner_id") && sessionPrefs.getBoolean("signed_in", false)
        sessionPrefs.edit().putLong("active_user_id", id).apply()
        if (migrate) {
            // Preserve old local learning data for the validated owner; saved words now come from the server.
            val editor = prefs.edit()
            val keys = setOf("name","level","goal","reminders","mastered","history","reviews","today_count","last_day","days","quiz_runs","quiz_correct","quiz_total","quiz_sessions")
            for ((key, value) in sessionPrefs.all) if (key in keys) when (value) {
                is String -> editor.putString(key,value)
                is Int -> editor.putInt(key,value)
                is Boolean -> editor.putBoolean(key,value)
                is Set<*> -> editor.putStringSet(key,value.filterIsInstance<String>().toSet())
            }
            editor.apply()
            sessionPrefs.edit().putLong("legacy_owner_id",id).apply()
        }
        name = user.fullName ?: user.username ?: "Bạn học"
        level = levelLabel(user.cefrLevel ?: when(user.englishLevel) {
            "INTERMEDIATE" -> "B1"; "ADVANCED" -> "B2"; else -> "A1"
        })
        goal = user.dailyGoal ?: 10
        reminders = user.remindersEnabled
        reminderMinutes = user.reminderMinutes
        onboardingCompleted = user.onboardingCompleted
        role = user.role ?: "USER"
        signedIn = true
        com.example.englishlearningapp.notifications.ReminderScheduler.sync(context)
    }

    fun clearSession() {
        com.example.englishlearningapp.notifications.ReminderScheduler.cancel(context)
        sessionPrefs.edit().remove("token").remove("active_user_id").remove("role").putBoolean("signed_in",false).apply()
    }
    var role: String
        get() = sessionPrefs.getString("role","USER") ?: "USER"
        set(value) { sessionPrefs.edit().putString("role",value).apply() }
    val isAdmin get() = signedIn && userId!=null && !token.isNullOrBlank() && role=="ADMIN"
    var signedIn: Boolean
        get() = sessionPrefs.getBoolean("signed_in", false)
        set(value) { sessionPrefs.edit().putBoolean("signed_in", value).apply() }
    var token: String?
        get() = sessionPrefs.getString("token", null)
        set(value) {
            sessionPrefs.edit().apply { if (value == null) remove("token") else putString("token", value) }.apply()
        }
    var name: String
        get() = prefs.getString("name", "Bạn học") ?: "Bạn học"
        set(value) { prefs.edit().putString("name", value).apply() }
    var level: String
        get() = prefs.getString("level", "A1 • Mới bắt đầu") ?: "A1 • Mới bắt đầu"
        set(value) { prefs.edit().putString("level", value).apply() }
    var goal: Int
        get() = prefs.getInt("goal", 10)
        set(value) { prefs.edit().putInt("goal", value).apply() }
    var reminders: Boolean
        get() = prefs.getBoolean("reminders", false)
        set(value) { prefs.edit().putBoolean("reminders", value).apply() }
    var reminderMinutes: Int
        get() = prefs.getInt("reminder_minutes",1200)
        set(value) { prefs.edit().putInt("reminder_minutes",value).apply() }
    var pendingReminderDates: Set<String>
        get() = prefs.getStringSet("pending_reminder_dates",emptySet())?.toSet() ?: emptySet()
        set(value) { prefs.edit().putStringSet("pending_reminder_dates",value.toSet()).apply() }
    var lastReminderDate: String?
        get() = prefs.getString("last_reminder_date",null)
        set(value) { prefs.edit().putString("last_reminder_date",value).apply() }
    val dueCount get() = prefs.getInt("due_count",0)
    val summaryDate get() = prefs.getString("summary_date",null)
    var saved: Set<String>
        get() = prefs.getStringSet("saved", emptySet())?.toSet() ?: emptySet()
        set(value) { prefs.edit().putStringSet("saved", value.toSet()).apply() }
    var mastered: Set<String>
        get() = prefs.getStringSet("mastered", emptySet())?.toSet() ?: emptySet()
        set(value) { prefs.edit().putStringSet("mastered", value.toSet()).apply() }
    var history: List<String>
        get() = readList("history", emptyList())
        set(value) { prefs.edit().putString("history", JSONArray(value).toString()).apply() }
    var pendingReview: String?
        get() = prefs.getString("pending_review",null)
        set(value) { prefs.edit().putString("pending_review",value).apply() }
    var activeGame: String?
        get() = prefs.getString("active_game",null)
        set(value) { prefs.edit().putString("active_game",value).apply() }
    var pendingGameFinish: String?
        get() = prefs.getString("pending_game_finish",null)
        set(value) { prefs.edit().putString("pending_game_finish",value).apply() }
    var localGameState: String?
        get() = prefs.getString("local_game_state",null)
        set(value) { prefs.edit().putString("local_game_state",value).apply() }
    var activeDefense: String?
        get() = prefs.getString("active_defense",null)
        set(value) { prefs.edit().putString("active_defense",value).apply() }
    var pendingDefenseFinish: String?
        get() = prefs.getString("pending_defense_finish",null)
        set(value) { prefs.edit().putString("pending_defense_finish",value).apply() }
    var localDefenseState: String?
        get() = prefs.getString("local_defense_state",null)
        set(value) { prefs.edit().putString("local_defense_state",value).apply() }
    var activeQuiz: String?
        get() = prefs.getString("active_quiz",null)
        set(value) { prefs.edit().putString("active_quiz",value).apply() }
    var activeQuizMode: String?
        get() = prefs.getString("active_quiz_mode", null)
        set(value) { prefs.edit().putString("active_quiz_mode", value).apply() }
    var pendingQuizAnswer: String?
        get() = prefs.getString("pending_quiz_answer",null)
        set(value) { prefs.edit().putString("pending_quiz_answer",value).apply() }
    var onboardingCompleted: Boolean
        get() = prefs.getBoolean("onboarding_completed",false)
        set(value) { prefs.edit().putBoolean("onboarding_completed",value).apply() }
    fun levelLabel(code: String) = when(code) {
        "A2" -> "A2 • Cơ bản"; "B1" -> "B1 • Trung cấp"; "B2" -> "B2 • Khá"; else -> "A1 • Mới bắt đầu"
    }
    fun applyLearning(data: com.example.englishlearningapp.data.model.LearningSummaryDto) {
        prefs.edit().putStringSet("mastered",data.progress.filter { it.status=="MASTERED" }.map { it.vocabularyId.toString() }.toSet())
            .putInt("reviews",data.reviewCount).putInt("today_count",data.todayCount)
            .putInt("server_streak",data.currentStreak).putInt("quiz_runs",data.quizRuns)
            .putInt("quiz_correct",data.quizCorrect).putInt("quiz_total",data.quizTotal)
            .putStringSet("days",data.days.filter { it.count>0 }.map { it.date }.toSet()).apply()
        prefs.edit().putInt("due_count",data.dueCount).putString("summary_date",data.today).apply()
        goal=data.dailyGoal
    }
    val reviews get() = prefs.getInt("reviews",0)
    val todayCount get() = prefs.getInt("today_count",0)
    val streak get() = prefs.getInt("server_streak",0)
    val studyDays get() = prefs.getStringSet("days",emptySet())?.toSet() ?: emptySet()
    val quizRuns get() = prefs.getInt("quiz_runs",0)
    val quizCorrect get() = prefs.getInt("quiz_correct",0)
    val quizTotal get() = prefs.getInt("quiz_total",0)
    private fun readList(key: String, defaults: List<String>): List<String> = runCatching {
        val array = JSONArray(prefs.getString(key,JSONArray(defaults).toString()))
        (0 until array.length()).mapNotNull { array.opt(it) as? String }
    }.getOrDefault(defaults)
}

