package com.notpr.emberlist.domain

import java.time.DateTimeException
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

/** Read-only Upcoming preview. Only the server creates, edits or removes occurrences. */
internal object RecurrenceEngine {
    fun nextDue(currentDueAt: Long, rule: String, zoneId: ZoneId = ZoneId.systemDefault()): Long? {
        return nextAt(currentDueAt, rule, zoneId, keepTime = false)
    }

    fun nextAt(
        currentAt: Long,
        rule: String,
        zoneId: ZoneId = ZoneId.systemDefault(),
        keepTime: Boolean = true
    ): Long? = try {
        preview(currentAt, rule, zoneId, keepTime)
    } catch (_: DateTimeException) {
        null // A malformed imported rule can exceed the calendar range.
    } catch (_: ArithmeticException) {
        null // The projected date may not fit into epoch milliseconds.
    }

    private fun preview(currentAt: Long, rule: String, zoneId: ZoneId, keepTime: Boolean): Long? {
        val parts = mutableMapOf<String, String>()
        for (part in rule.uppercase().split(';')) {
            if (part.isBlank()) continue
            val field = part.trim().split('=', limit = 2)
            if (field.size != 2 || field[0] !in setOf("FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY")) return null
            if (parts.put(field[0], field[1]) != null) return null
        }
        val freq = parts["FREQ"] ?: return null
        val interval = (parts["INTERVAL"] ?: "1").toIntOrNull()?.takeIf { it > 0 } ?: return null
        val byDay = parts["BYDAY"]?.split(",")?.map { parseDay(it) ?: return null }
        if (byDay != null && freq != "WEEKLY") return null
        val byMonthDay = parts["BYMONTHDAY"]?.let {
            if (freq != "MONTHLY") return null
            it.toIntOrNull()?.takeIf { day -> day in 1..31 } ?: return null
        }

        val currentZoned = Instant.ofEpochMilli(currentAt).atZone(zoneId)
        val currentDate = currentZoned.toLocalDate()
        val currentTime = currentZoned.toLocalTime()

        val nextDate = when (freq) {
            "DAILY" -> currentDate.plusDays(interval.toLong())
            "WEEKLY" -> {
                if (!byDay.isNullOrEmpty()) {
                    val sortedDays = byDay.distinct().sortedBy { it.value }
                    val currentDow = currentDate.dayOfWeek
                    val laterDay = sortedDays.firstOrNull { it.value > currentDow.value }
                    if (laterDay != null) {
                        currentDate.with(TemporalAdjusters.next(laterDay))
                    } else {
                        val firstDay = sortedDays.first()
                        val baseNext = currentDate.with(TemporalAdjusters.next(firstDay))
                        if (interval > 1) baseNext.plusWeeks((interval - 1).toLong()) else baseNext
                    }
                } else {
                    currentDate.plusWeeks(interval.toLong())
                }
            }
            "MONTHLY" -> {
                if (byMonthDay != null) {
                    findMonthWithDay(currentDate, interval, byMonthDay)
                } else {
                    currentDate.plusMonths(interval.toLong())
                }
            }
            "YEARLY" -> currentDate.plusYears(interval.toLong())
            else -> return null
        }

        val time = if (keepTime) currentTime else LocalTime.MIDNIGHT
        return LocalDateTime.of(nextDate, time).atZone(zoneId).toInstant().toEpochMilli()
    }

    private fun parseDay(token: String): DayOfWeek? {
        return when (token.uppercase()) {
            "MO" -> DayOfWeek.MONDAY
            "TU" -> DayOfWeek.TUESDAY
            "WE" -> DayOfWeek.WEDNESDAY
            "TH" -> DayOfWeek.THURSDAY
            "FR" -> DayOfWeek.FRIDAY
            "SA" -> DayOfWeek.SATURDAY
            "SU" -> DayOfWeek.SUNDAY
            else -> null
        }
    }

    private fun findMonthWithDay(base: LocalDate, interval: Int, targetDay: Int): LocalDate {
        var candidate = base.plusMonths(interval.toLong())
        if (candidate.lengthOfMonth() < targetDay) candidate = candidate.plusMonths(1)
        return candidate.withDayOfMonth(targetDay)
    }
}
