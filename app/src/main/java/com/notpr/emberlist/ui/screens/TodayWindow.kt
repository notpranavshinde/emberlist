package com.notpr.emberlist.ui.screens

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import java.time.LocalDate
import java.time.ZoneId

internal data class TodayWindow(val date: LocalDate, val zone: ZoneId) {
    val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
    // Both Room queries include the last millisecond, even on 23- and 25-hour days.
    val endInclusive = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli() - 1

    companion object {
        fun current(zone: ZoneId = ZoneId.systemDefault()) = TodayWindow(LocalDate.now(zone), zone)
    }
}

internal fun observeTodayWindow(
    context: Context,
    lifecycle: Lifecycle = ProcessLifecycleOwner.get().lifecycle,
    current: () -> TodayWindow = { TodayWindow.current() }
): Flow<TodayWindow> = callbackFlow {
    val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            trySend(current())
        }
    }
    val filter = IntentFilter().apply {
        addAction(Intent.ACTION_DATE_CHANGED)
        addAction(Intent.ACTION_TIME_CHANGED)
        addAction(Intent.ACTION_TIMEZONE_CHANGED)
    }
    ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    val observer = object : DefaultLifecycleObserver {
        override fun onStart(owner: LifecycleOwner) {
            // The device may have slept through midnight.
            trySend(current())
        }
    }
    lifecycle.addObserver(observer)
    trySend(current())
    awaitClose {
        lifecycle.removeObserver(observer)
        context.unregisterReceiver(receiver)
    }
}
