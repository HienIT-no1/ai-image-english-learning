package com.example.englishlearningapp

import android.os.Bundle
import android.view.View
import androidx.navigation.NavOptions
import androidx.navigation.fragment.NavHostFragment
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.example.englishlearningapp.data.model.*
import kotlinx.coroutines.runBlocking
import org.hamcrest.Matcher
import org.hamcrest.Matchers.allOf
import org.hamcrest.Matchers.not
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.io.File
import android.graphics.Bitmap

/** Real emulator -> Retrofit -> disposable FastAPI/PostgreSQL. Never runs on the normal app. */
@RunWith(AndroidJUnit4::class)
class FullFlowTest {
    private var scenario: ActivityScenario<MainActivity>? = null
    private lateinit var activity: MainActivity
    private val password = "LensLearnTest123!"
    private fun await(matcher: Matcher<View>) {
        var last: Throwable? = null
        val deadline = System.currentTimeMillis() + 45000
        while (System.currentTimeMillis() < deadline) {
            try { onView(matcher).check(matches(isDisplayed())); return }
            catch(e: AssertionError) { last=e }
            catch(e: androidx.test.espresso.NoMatchingViewException) { last=e }
            Thread.sleep(200)
        }
        throw AssertionError("Timed out waiting for Android screen: $matcher",last)
    }
    @Before fun startQaOnly() {
        assumeTrue("Full flows require the isolated QA package",BuildConfig.APPLICATION_ID.endsWith(".qa") && BuildConfig.API_BASE_URL=="http://127.0.0.1:8011/")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        context.getSharedPreferences("learning_demo",0).edit().clear().commit()
        scenario=ActivityScenario.launch(MainActivity::class.java)
        scenario!!.onActivity { activity=it }
        await(withId(R.id.input_auth_name))
    }
    @After fun close() { scenario?.close() }
    private fun login(username: String) {
        onView(withId(R.id.input_auth_name)).perform(replaceText(username),closeSoftKeyboard())
        onView(withId(R.id.input_auth_password)).perform(replaceText(password),closeSoftKeyboard())
        onView(withText("Đăng nhập  →")).perform(scrollTo(),click())
        if(username=="web_test_admin") {
            val deadline=System.currentTimeMillis()+45000
            while(!activity.store.isAdmin && System.currentTimeMillis()<deadline) Thread.sleep(200)
            assertTrue(activity.store.isAdmin)
            await(withText("Tổng quan hệ thống"))
        } else await(withId(R.id.bottom_nav))
        assertTrue(activity.store.signedIn)
    }
    private fun learner(): String {
        val name="mobileqa"+UUID.randomUUID().toString().replace("-","").take(12)
        runBlocking {
            activity.auth.register(name,"$name@example.com",password).getOrThrow()
            activity.auth.updateProfile("Mobile QA","A2",15,false).getOrThrow()
        }
        activity.auth.logout()
        login(name)
        return name
    }
    private fun go(destination: Int,arguments: Bundle?=null) {
        scenario!!.onActivity {
            val nav=(it.supportFragmentManager.findFragmentById(R.id.nav_host) as NavHostFragment).navController
            nav.navigate(destination,arguments,NavOptions.Builder().setLaunchSingleTop(true).setPopUpTo(R.id.homeFragment,false).build())
        }
    }
    @Test fun registrationProfileCatalogSearchAndRecreation() {
        val username=learner()
        runBlocking {
            activity.words.loadCatalog("all").getOrThrow()
            assertTrue(activity.words.words.size>=5000)
            assertNotNull(activity.words.findByEnglish("graduation"))
            val shared=activity.words.words.firstOrNull { it.english.startsWith("qacrossplatform") && it.meaning.contains("được sửa trên web") }
            assertNotNull("Word created in web admin must be visible on Android",shared)
            assertTrue(shared!!.meaning.contains("được sửa trên web"))
            assertTrue(activity.words.search("tot nghiep","all",emptySet()).any { it.english=="graduation" })
            val profile=activity.auth.restore().getOrThrow()!!
            assertEquals(username,profile.username)
            assertEquals(15,profile.dailyGoal)
            assertEquals("A2",profile.cefrLevel)
        }
        go(R.id.wordsFragment,Bundle().apply { putString("topic","all") })
        await(withId(R.id.input_word_search))
        onView(withId(R.id.input_word_search)).perform(replaceText("graduation"),closeSoftKeyboard())
        onView(allOf(withText("graduation"),not(withId(R.id.input_word_search)))).perform(scrollTo(),click())
        await(withText("graduation"))
        scenario!!.recreate()
        scenario!!.onActivity { activity=it }
        await(withId(R.id.bottom_nav))
        assertEquals(username,runBlocking { activity.auth.restore().getOrThrow()!!.username })
        go(R.id.profileFragment);await(withId(R.id.screen_scroll))
        go(R.id.progressFragment);await(withId(R.id.screen_scroll))
        go(R.id.notificationsFragment);await(withId(R.id.screen_scroll))
        go(R.id.gamesFragment);await(withId(R.id.screen_scroll))
        val image=InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        val file=File(activity.getExternalFilesDir(null),"qa-android.png")
        file.outputStream().use { image.compress(Bitmap.CompressFormat.PNG,100,it) }
    }
    @Test fun flashcardQuizGamesAndNotificationsUseRealServer() {
        learner()
        runBlocking {
            activity.words.loadCatalog("all").getOrThrow()
            val cat=activity.words.findByEnglish("cat")!!
            val book=activity.words.findByEnglish("book")!!
            activity.collections.toggle(cat.id).getOrThrow()
            activity.collections.toggle(book.id).getOrThrow()
            assertEquals(2,activity.store.saved.size)
        }
        go(R.id.flashcardFragment)
        await(withText("Lật thẻ"));onView(withText("Lật thẻ")).perform(scrollTo(),click())
        await(withText("✓  Đã nhớ"));onView(withText("✓  Đã nhớ")).perform(scrollTo(),click())
        await(withText("Lật thẻ"));onView(withText("Lật thẻ")).perform(scrollTo(),click())
        await(withText("↻  Cần ôn lại"));onView(withText("↻  Cần ôn lại")).perform(scrollTo(),click())
        await(withText("Một bước tiến thật tốt!"))
        go(R.id.homeFragment)
        runBlocking {
            activity.learning.load().getOrThrow()
            val baseline=activity.learning.snapshot!!.reviewCount
            assertEquals(2,baseline)
            var answered=0
            for(mode in listOf("image","word","listen","fill","mixed")) {
                val quiz=activity.quizzes.start(mode).getOrThrow()
                assertEquals(8,quiz.totalQuestions)
                for((index,q) in quiz.questions.withIndex()) {
                    val answer=if(q.questionType=="FILL_BLANK") q.word.word else q.word.vocabularyId.toString()
                    assertTrue(activity.quizzes.answer(quiz.attemptId,q.questionId,answer).getOrThrow().feedback.isCorrect)
                    answered++
                    if(index==0) {
                        val resumed=activity.quizzes.start(mode).getOrThrow()
                        assertEquals(quiz.attemptId,resumed.attemptId);assertEquals(1,resumed.answeredCount)
                        activity.quizzes.answer(quiz.attemptId,q.questionId,answer).getOrThrow()
                    }
                }
                val result=activity.quizzes.complete(quiz.attemptId).getOrThrow()
                assertTrue(result.completed);assertEquals(8,result.correctAnswers)
                activity.quizzes.complete(quiz.attemptId).getOrThrow()
            }
            assertEquals(baseline+answered,activity.learning.snapshot!!.reviewCount)
            for(repository in listOf(activity.games,activity.defense)) {
                val run=repository.start("SAVED").getOrThrow()
                assertTrue(run.round.words.isNotEmpty())
                val request=GameFinishRequest(run.round.words.map { GameOutcomeDto(it.vocabularyId,"SOLVED",it.word) })
                val finished=repository.finish(run,request).getOrThrow()
                assertTrue(finished.totalScore>0)
                val before=activity.learning.snapshot!!.reviewCount
                repository.finish(run,request).getOrThrow()
                assertEquals(before,activity.learning.snapshot!!.reviewCount)
            }
            assertTrue(activity.notifications.inbox().getOrThrow().items.isEmpty())
            activity.notifications.readAll().getOrThrow()
            activity.notifications.due().getOrThrow()
            assertTrue(activity.admin.summary().isFailure)
            activity.collections.toggle(activity.words.findByEnglish("book")!!.id).getOrThrow()
            assertEquals(1,activity.store.saved.size)
        }
    }
    @Test fun adminWritesAndMultipleMeaningsRemainVisible() {
        login("web_test_admin")
        runBlocking {
            assertTrue(activity.store.isAdmin)
            assertTrue(activity.admin.summary().getOrThrow().vocabularies>=5000)
            assertTrue(activity.admin.users(0).getOrThrow().isNotEmpty())
            val old=activity.admin.words().getOrThrow().first { it.word=="book" }
            assertTrue(old.meanings.size>=2)
            val sample=old.examples.firstOrNull()
            activity.admin.saveWord(old.vocabularyId,AdminWordRequest(old.word,old.ipa ?: "",old.meanings.first().meaningVi,sample?.sentenceEn ?: "",sample?.sentenceVi ?: "",old.topics.map { it.topicId })).getOrThrow()
            val preserved=activity.admin.words().getOrThrow().first { it.vocabularyId==old.vocabularyId }
            assertEquals(old.meanings,preserved.meanings);assertEquals(old.examples,preserved.examples)
            val slug="mobileqa-"+UUID.randomUUID().toString().take(8)
            val topic=activity.admin.saveTopic(null,AdminTopicRequest("Mobile QA temporary",slug,"Q")).getOrThrow()
            activity.admin.saveTopic(topic.topicId,AdminTopicRequest("Mobile QA edited",slug,"Q")).getOrThrow()
            activity.admin.deleteTopic(topic.topicId).getOrThrow()
            assertFalse(activity.admin.topics().getOrThrow().any { it.topicId==topic.topicId })
            val cross=activity.admin.topics().getOrThrow().first { it.slug.startsWith("qa-cross-platform") }
            val request=AdminWordRequest("qamobilecrossplatform"+UUID.randomUUID().toString().take(4),"/test/","từ kiểm thử tạo trên Android","Mobile changes are shared.","Thay đổi trên mobile được dùng chung.",listOf(cross.topicId))
            val created=activity.admin.saveWord(null,request).getOrThrow()
            activity.admin.saveWord(created.vocabularyId,request.copy(meaningVi="từ được sửa trên Android")).getOrThrow()
            activity.words.loadCatalog("all").getOrThrow()
            assertTrue(activity.words.findByEnglish(request.word)!!.meaning.contains("được sửa trên Android"))
        }
        go(R.id.adminFragment);await(withId(R.id.screen_scroll))
    }
    @Test fun realApplePhotoAndInvalidImage() {
        learner()
        val bytes=InstrumentationRegistry.getInstrumentation().context.assets.open("red_apple.jpg").use { it.readBytes() }
        runBlocking {
            val result=activity.ai.detectRealtime(bytes,.35f).getOrThrow()
            assertTrue(result.detections.any { it.label.equals("apple",true) })
            assertFalse(result.detections.any { it.label.equals("pomegranate",true) })
            assertTrue(activity.ai.detectRealtime("not an image".toByteArray()).isFailure)
        }
    }
}
