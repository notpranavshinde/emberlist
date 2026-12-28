package com.notpr.emberlist

import android.content.Context
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.ui.screens.SettingsScreen
import com.notpr.emberlist.ui.theme.EmberlistTheme
import org.junit.Rule
import org.junit.Test
import org.junit.rules.RuleChain

class SettingsScreenTest {
    private val boundDriveWorkspaceRule = BoundDriveWorkspaceRule()
    private val composeRule = createComposeRule()

    @get:Rule
    val rules: RuleChain = RuleChain
        .outerRule(boundDriveWorkspaceRule)
        .around(composeRule)

    @Test
    fun settingsShowsOnlyCloudSyncAndPreferences() {
        val app = ApplicationProvider.getApplicationContext<Context>() as EmberlistApp
        composeRule.setContent {
            EmberlistTheme {
                CompositionLocalProvider(LocalAppContainer provides app.container) {
                    SettingsScreen(padding = PaddingValues())
                }
            }
        }

        composeRule.onNodeWithText("Settings").assertIsDisplayed()
        composeRule.onNodeWithText("Cloud sync").assertIsDisplayed()
        composeRule.onNodeWithText("instrumentation@example.invalid").assertIsDisplayed()
        composeRule.onNodeWithText("Sync now").assertIsEnabled()
        composeRule.onNodeWithText("Preferences").assertIsDisplayed()
        composeRule.onNodeWithText("Anonymous analytics").assertIsDisplayed()
        composeRule.onNodeWithText("Show completed in Today").assertIsDisplayed()
        composeRule.onNodeWithText("Use 24-hour time").assertIsDisplayed()
        composeRule.onNodeWithText("Week starts on").assertIsDisplayed()

        composeRule.onAllNodesWithText("Getting started").assertCountEquals(0)
        composeRule.onAllNodesWithText("Daily local backup (keeps 7)").assertCountEquals(0)
        composeRule.onAllNodesWithText("Reset anonymous analytics ID").assertCountEquals(0)
        composeRule.onAllNodesWithText("Backup now").assertCountEquals(0)
        composeRule.onAllNodesWithText("Restore backup").assertCountEquals(0)
        composeRule.onAllNodesWithText("Export").assertCountEquals(0)
        composeRule.onAllNodesWithText("Import").assertCountEquals(0)

        composeRule.onAllNodes(isToggleable()).assertCountEquals(3)
        composeRule.onAllNodes(isToggleable()).onFirst().performClick()
        composeRule.onAllNodes(isToggleable()).onFirst().performClick()

        weekStartButton("Monday").performClick()
        composeRule.onAllNodesWithText("Sunday").assertCountEquals(1)
        composeRule.onNodeWithText("Sunday").performClick()
        weekStartButton("Sunday").performClick()
        composeRule.onNodeWithText("Monday").performClick()
        weekStartButton("Monday")
    }

    private fun weekStartButton(day: String): androidx.compose.ui.test.SemanticsNodeInteraction {
        // The settings flow updates asynchronously after the picker closes.
        val button = hasText(day) and hasClickAction() and !hasAnyAncestor(isDialog())
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodes(button).fetchSemanticsNodes().size == 1
        }
        return composeRule.onNode(button).assertIsDisplayed()
    }
}
