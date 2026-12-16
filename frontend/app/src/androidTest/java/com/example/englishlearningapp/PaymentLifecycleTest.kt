package com.example.englishlearningapp

import android.os.Bundle
import android.view.View
import androidx.navigation.fragment.NavHostFragment
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.hamcrest.Matcher
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Run after a Sandbox purchase with web_test_user on the disposable QA database. */
@RunWith(AndroidJUnit4::class)
class PaymentLifecycleTest {
    private fun await(matcher:Matcher<View>) {
        val deadline=System.currentTimeMillis()+45000
        var last:Throwable?=null
        while(System.currentTimeMillis()<deadline){
            try{onView(matcher).check(matches(isDisplayed()));return}
            catch(e:AssertionError){last=e}
            catch(e:androidx.test.espresso.NoMatchingViewException){last=e}
            Thread.sleep(200)
        }
        throw AssertionError("Payment screen not ready: $matcher",last)
    }
    @Test fun purchasedTopicSurvivesRecreationAndClosingWhileLoading(){
        assumeTrue(BuildConfig.APPLICATION_ID.endsWith(".qa") && BuildConfig.API_BASE_URL=="http://127.0.0.1:8011/")
        InstrumentationRegistry.getInstrumentation().targetContext.getSharedPreferences("learning_demo",0).edit().clear().commit()
        val scenario=ActivityScenario.launch(MainActivity::class.java)
        lateinit var activity:MainActivity
        scenario.onActivity{activity=it}
        try{
            await(withId(R.id.input_auth_name))
            onView(withId(R.id.input_auth_name)).perform(replaceText("web_test_user"),closeSoftKeyboard())
            onView(withId(R.id.input_auth_password)).perform(replaceText("LensLearnTest123!"),closeSoftKeyboard())
            onView(withText("Đăng nhập  →")).perform(scrollTo(),click())
            await(withId(R.id.bottom_nav))
            runBlocking{activity.words.loadTopics().getOrThrow()}
            val purchased=activity.words.topics.firstOrNull{it.isPaid && it.hasAccess}
            assumeTrue("Complete a Sandbox purchase with web_test_user first",purchased!=null)
            val id=purchased!!.id
            fun go(destination:Int){
                scenario.onActivity{
                    val nav=(it.supportFragmentManager.findFragmentById(R.id.nav_host) as NavHostFragment).navController
                    nav.navigate(destination,Bundle().apply{putString("topic",id)})
                }
            }
            go(R.id.wordsFragment)
            await(withId(R.id.input_word_search))
            repeat(3){
                scenario.recreate();scenario.onActivity{activity=it}
                await(withId(R.id.bottom_nav))
                go(R.id.wordsFragment)
                await(withId(R.id.input_word_search))
                assertTrue(activity.words.topics.first{it.id==id}.hasAccess)
            }
            // Reproduce the former crash: destroy the screen before its next load finishes.
            go(R.id.homeFragment)
            go(R.id.wordsFragment)
            scenario.recreate();scenario.onActivity{activity=it}
        }finally{
            scenario.close()
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        }
    }
}
