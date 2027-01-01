package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.domain.TaskUndo
import com.notpr.emberlist.ui.UndoController
import com.notpr.emberlist.ui.UndoEvent
import kotlinx.coroutines.launch

/** Runs a task operation and offers its undo, if it changed anything. */
internal fun ViewModel.launchUndoable(undoController: UndoController, operation: suspend () -> TaskUndo?) {
    viewModelScope.launch {
        operation()?.let { undoController.post(UndoEvent(it.message, undo = it.undo)) }
    }
}
