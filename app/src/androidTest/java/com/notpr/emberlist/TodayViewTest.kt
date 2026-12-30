package com.notpr.emberlist

import android.Manifest
import android.content.Context
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.rule.GrantPermissionRule
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.RuleChain

class TodayViewTest {
    private val notificationPermissionRule =
        GrantPermissionRule.grant(Manifest.permission.POST_NOTIFICATIONS)
    private val boundWorkspaceRule = BoundWorkspaceRule()

    val composeRule = createAndroidComposeRule<MainActivity>()

    @get:Rule
    val rules: RuleChain = RuleChain
        .outerRule(notificationPermissionRule)
        .around(boundWorkspaceRule)
        .around(composeRule)

    @Test
    fun todayTabRenders() {
        composeRule.onNodeWithTag("today-screen-title").assertIsDisplayed()
    }

    @Test
    fun todaySubtaskExpanderShowsChildTask() {
        val app = ApplicationProvider.getApplicationContext<Context>() as EmberlistApp
        val suffix = System.currentTimeMillis().toString()
        val parent = task("today-parent-$suffix", "Parent $suffix", null)
        val child = task("today-child-$suffix", "Child $suffix", parent.id)
        runBlocking {
            app.container.repository.upsertTask(parent)
            app.container.repository.upsertTask(child)
        }

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText(parent.title).fetchSemanticsNodes().isNotEmpty()
        }
        assertTrue(composeRule.onAllNodesWithText(child.title).fetchSemanticsNodes().isEmpty())
        composeRule.onNodeWithTag("task-expand-${parent.id}").performClick()
        composeRule.onNodeWithText(child.title).assertIsDisplayed()
    }

    @Test
    fun todaySelectionExposesActionsAndRestoresTheCompletionControlOnCancel() {
        val app = ApplicationProvider.getApplicationContext<Context>() as EmberlistApp
        val suffix = System.currentTimeMillis().toString()
        val item = task("selection-$suffix", "Select $suffix", null).copy(order = -1)
        runBlocking { app.container.repository.upsertTask(item) }

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText(item.title).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("today-summary").assertIsDisplayed()
        composeRule.onNodeWithTag("task-toggle-${item.id}").assertIsOff()
        composeRule.onNodeWithText(item.title).performSemanticsAction(SemanticsActions.OnLongClick)
        composeRule.onNodeWithText(item.title).assertIsSelected()
        composeRule.onNodeWithText("1 selected").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Cancel selection").performClick()
        composeRule.onNodeWithTag("task-toggle-${item.id}").assertIsOff()
    }

    @Test
    fun recurringCompletionAndUndoOnlyEditTheSelectedTaskOffline() {
        val app = ApplicationProvider.getApplicationContext<EmberlistApp>()
        val repo = app.container.repository
        val suffix = System.currentTimeMillis().toString()
        val parent = task("repeat-$suffix", "Daily $suffix", null).copy(recurringRule = "FREQ=DAILY", order = -1)
        val child = task("child-$suffix", "Child $suffix", parent.id)
        runBlocking {
            app.container.onboardingRepository.dismiss()
            repo.upsertTask(parent)
            repo.upsertTask(child)
        }

        composeRule.waitUntil(10_000) {
            composeRule.onAllNodesWithText(parent.title).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("task-toggle-${parent.id}").performClick()
        composeRule.waitUntil(10_000) {
            composeRule.onAllNodesWithText("Undo").fetchSemanticsNodes().isNotEmpty()
        }
        runBlocking {
            assertTrue(repo.getTask(parent.id)?.status == TaskStatus.COMPLETED)
            assertTrue(repo.getTask(child.id) == child)
        }
        composeRule.onNodeWithText("Undo").performClick()
        composeRule.waitUntil(10_000) {
            runBlocking { repo.getTask(parent.id)?.status == TaskStatus.OPEN }
        }
        composeRule.onNodeWithTag("task-toggle-${parent.id}").assertIsOff()
    }

    private fun task(id: String, title: String, parentTaskId: String?) = TaskEntity(
        id = id,
        title = title,
        description = "",
        projectId = null,
        sectionId = null,
        priority = Priority.P4,
        dueAt = System.currentTimeMillis(),
        allDay = false,
        deadlineAt = null,
        deadlineAllDay = false,
        recurringRule = null,
        deadlineRecurringRule = null,
        status = TaskStatus.OPEN,
        completedAt = null,
        parentTaskId = parentTaskId,
        locationId = null,
        locationTriggerType = null,
        order = 0,
        createdAt = System.currentTimeMillis(),
        updatedAt = System.currentTimeMillis(),
        deletedAt = null
    )
}
