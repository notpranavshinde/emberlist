import {
    addDays,
    endOfDay,
    startOfDay,
} from 'date-fns';
import type {
    Priority,
    Project,
    Reminder,
    Section,
    SyncPayload,
    Task,
} from '../types/sync';
import { resolveWeekInterval } from './webPreferences';
import { nextOccurrence } from '../../shared/recurrence.js';

export type SearchFilter =
    | 'ALL'
    | 'OVERDUE'
    | 'TODAY'
    | 'THIS_WEEK'
    | 'HIGH_PRIORITY'
    | 'INBOX'
    | 'NO_DUE'
    | 'HAS_DEADLINE'
    | 'NO_DEADLINE'
    | 'RECURRING'
    | 'HAS_REMINDER'
    | 'ARCHIVED';

export type TaskDraft = {
    title: string;
    description: string;
    projectId: string | null;
    projectName: string | null;
    sectionId: string | null;
    sectionName: string | null;
    priority: Priority;
    dueAt: number | null;
    allDay: boolean;
    deadlineAt: number | null;
    deadlineAllDay: boolean;
    recurringRule: string | null;
    deadlineRecurringRule: string | null;
    parentTaskId: string | null;
    reminders: TaskReminderDraft[];
};

export type TaskReminderDraft =
    | { kind: 'ABSOLUTE'; timeAt: number }
    | { kind: 'OFFSET'; offsetMinutes: number };

export type TodayViewData = {
    overdue: Task[];
    today: Task[];
    completedToday: Task[];
};

export type FlattenedTask = {
    task: Task;
    depth: number;
    hasVisibleSubtasks: boolean;
    visibleSubtaskCount: number;
};

const HIGH_PRIORITIES: Priority[] = ['P1', 'P2'];

export function createTaskDraft(projectId: string | null = null): TaskDraft {
    return {
        title: '',
        description: '',
        projectId,
        projectName: null,
        sectionId: null,
        sectionName: null,
        priority: 'P4',
        dueAt: null,
        allDay: true,
        deadlineAt: null,
        deadlineAllDay: false,
        recurringRule: null,
        deadlineRecurringRule: null,
        parentTaskId: null,
        reminders: [],
    };
}

export function getActiveProjects(payload: SyncPayload, includeArchived: boolean = false): Project[] {
    return payload.projects
        .filter(project => !project.deletedAt && (includeArchived || !project.archived))
        .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));
}

// Project lists include subtasks. The Inbox badge counts only top-level tasks.
export function getNavigationCounts(tasks: readonly Task[]) {
    const projects = new Map<string, number>();
    let inbox = 0;
    for (const task of tasks) {
        if (task.deletedAt || task.status !== 'OPEN') continue;
        if (task.projectId !== null) {
            projects.set(task.projectId, (projects.get(task.projectId) ?? 0) + 1);
        } else if (task.parentTaskId === null) {
            inbox++;
        }
    }
    return { inbox, projects };
}

export function getInboxTasks(payload: SyncPayload): Task[] {
    return getOpenTasks(payload)
        .filter(task => task.projectId === null && task.parentTaskId === null)
        .sort(compareTaskOrder);
}

export function getCompletedInboxTasks(payload: SyncPayload): Task[] {
    return getCompletedTasks(payload)
        .filter(task => task.projectId === null)
        .sort(compareTasks);
}

export function getProjectById(payload: SyncPayload, projectId: string): Project | undefined {
    return payload.projects.find(project => project.id === projectId && !project.deletedAt);
}

export function getTaskById(payload: SyncPayload, taskId: string): Task | undefined {
    return payload.tasks.find(task => task.id === taskId && !task.deletedAt);
}

export function getProjectSections(payload: SyncPayload, projectId: string): Section[] {
    return payload.sections
        .filter(section => section.projectId === projectId && !section.deletedAt)
        .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));
}

export function getProjectTasks(payload: SyncPayload, projectId: string, includeArchived: boolean = false): Task[] {
    return payload.tasks
        .filter(task => {
            if (task.projectId !== projectId || task.deletedAt) return false;
            if (includeArchived) return task.status !== 'COMPLETED';
            return task.status === 'OPEN';
        })
        .sort(compareTaskOrder);
}

export function getCompletedProjectTasks(payload: SyncPayload, projectId: string): Task[] {
    return getCompletedTasks(payload)
        .filter(task => task.projectId === projectId)
        .sort(compareTasks);
}

export function getSubtasks(payload: SyncPayload, parentTaskId: string): Task[] {
    return payload.tasks
        .filter(task => task.parentTaskId === parentTaskId && !task.deletedAt && task.status !== 'ARCHIVED')
        .sort(compareTasks);
}

export function isEditableTimeReminder(reminder: Reminder): boolean {
    return !reminder.deletedAt && reminder.enabled && reminder.type === 'TIME';
}

export function getTaskReminderDrafts(payload: SyncPayload, taskId: string): TaskReminderDraft[] {
    return payload.reminders
        .filter(reminder => reminder.taskId === taskId && isEditableTimeReminder(reminder))
        .sort(compareReminders)
        .map(reminder =>
            reminder.timeAt !== null
                ? { kind: 'ABSOLUTE', timeAt: reminder.timeAt }
                : { kind: 'OFFSET', offsetMinutes: reminder.offsetMinutes ?? 0 }
        );
}

export function getTodayViewData(
    payload: SyncPayload,
    todayStart: number,
    todayEnd: number,
): TodayViewData {
    const openTasks = getOpenTasks(payload);
    const overdue = openTasks.filter(task => task.dueAt !== null && task.dueAt < todayStart).sort(compareTaskOrder);
    const today = openTasks.filter(task => task.dueAt !== null && task.dueAt >= todayStart && task.dueAt <= todayEnd).sort(compareTaskOrder);
    const completedToday = payload.tasks
        .filter(task =>
            !task.deletedAt &&
            task.status === 'COMPLETED' &&
            task.completedAt !== null &&
            task.completedAt >= todayStart &&
            task.completedAt <= todayEnd
        )
        .sort(compareTasks);

    return { overdue, today, completedToday };
}

export function getUpcomingGroups(payload: SyncPayload, todayStart = Date.now()): Array<{ dateKey: string; tasks: Task[] }> {
    const tomorrowStart = addDays(startOfDay(todayStart), 1).getTime();
    const grouped = new Map<string, Task[]>();

    getOpenTasks(payload)
        .filter(task => task.dueAt !== null && task.dueAt >= tomorrowStart)
        .sort(compareTaskOrder)
        .forEach(task => {
            const key = startOfDay(task.dueAt!).toISOString();
            const tasks = grouped.get(key) ?? [];
            tasks.push(task);
            grouped.set(key, tasks);
        });

    return Array.from(grouped.entries())
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([dateKey, tasks]) => ({ dateKey, tasks }));
}

export function getUpcomingOpenTasks(overdue: Task[], groups: Array<{ tasks: Task[] }>): Task[] {
    return [...overdue, ...groups.flatMap(group => group.tasks)];
}

export function getUpcomingCompletedTasks(payload: SyncPayload, todayStart = Date.now()): Task[] {
    const tomorrowStart = addDays(startOfDay(todayStart), 1).getTime();
    return getCompletedTasks(payload)
        .filter(task => task.dueAt !== null && task.dueAt >= tomorrowStart)
        .sort(compareTasks);
}

// Build once per workspace snapshot, then reuse the text and parent indexes as the query changes.
export function createTaskSearch(payload: SyncPayload) {
    const projects = new Map(payload.projects.map(project => [project.id, project.name]));
    const sections = new Map(payload.sections.map(section => [section.id, section.name]));
    const reminderTaskIds = new Set(payload.reminders.filter(reminder => !reminder.deletedAt).map(reminder => reminder.taskId));
    const openById = new Map<string, Task>();
    const entries = payload.tasks.filter(task => !task.deletedAt).map(task => {
        if (task.status === 'OPEN') openById.set(task.id, task);
        const project = task.projectId ? projects.get(task.projectId) ?? '' : 'inbox';
        const section = task.sectionId ? sections.get(task.sectionId) ?? '' : '';
        const text = [task.title, task.description, project, section].join(' ').toLowerCase();
        return { task, text };
    });

    return (query: string, filters: Set<SearchFilter>, now = Date.now()) => {
        const needle = query.trim().toLowerCase();
        const archivedOnly = filters.has('ARCHIVED');
        const matches = createFilterPredicate(filters, reminderTaskIds, now);
        const includedIds = new Set<string>();
        const completed: Task[] = [];
        const archived: Task[] = [];

        for (const { task, text } of entries) {
            if ((task.status === 'ARCHIVED') !== archivedOnly) continue;
            if ((needle && !text.includes(needle)) || !matches(task)) continue;
            if (task.status === 'ARCHIVED') archived.push(task);
            else if (task.status === 'COMPLETED') completed.push(task);
            else {
                // Keep each matching subtask attached to its open ancestors, even if only the child matched.
                let current: Task | undefined = task;
                while (current && !includedIds.has(current.id)) {
                    includedIds.add(current.id);
                    current = current.parentTaskId ? openById.get(current.parentTaskId) : undefined;
                }
            }
        }
        const open = includedIds.size
            ? Array.from(openById.values()).filter(task => includedIds.has(task.id)).sort(compareTaskOrder)
            : [];
        return { open, completed: completed.sort(compareTasks), archived: archived.sort(compareTasks) };
    };
}

export function flattenTasksWithSubtasks(tasks: Task[]): FlattenedTask[] {
    if (!tasks.length) return [];

    const visibleTaskIds = new Set(tasks.map(task => task.id));
    const childrenByParent = new Map<string, Task[]>();
    const roots: Task[] = [];

    tasks.forEach(task => {
        if (task.parentTaskId && visibleTaskIds.has(task.parentTaskId)) {
            const siblings = childrenByParent.get(task.parentTaskId) ?? [];
            siblings.push(task);
            childrenByParent.set(task.parentTaskId, siblings);
            return;
        }
        roots.push(task);
    });

    const flattened: FlattenedTask[] = [];
    const visited = new Set<string>();

    const appendTask = (task: Task, depth: number) => {
        if (visited.has(task.id)) return;
        visited.add(task.id);

        const children = childrenByParent.get(task.id) ?? [];
        flattened.push({
            task,
            depth,
            hasVisibleSubtasks: children.length > 0,
            visibleSubtaskCount: children.length,
        });

        children.forEach(child => appendTask(child, depth + 1));
    };

    roots.forEach(task => appendTask(task, 0));
    tasks.forEach(task => appendTask(task, 0));

    return flattened;
}

export function createTask(payload: SyncPayload, draft: TaskDraft): SyncPayload {
    return createTaskRelative(payload, draft, null, 'after');
}

export function createTaskRelative(
    payload: SyncPayload,
    draft: TaskDraft,
    anchorTaskId: string | null,
    position: 'before' | 'after',
): SyncPayload {
    const now = Date.now();
    const resolvedProject = resolveProject(payload, draft, now);
    const resolvedSection = resolveSection(payload, draft, resolvedProject?.id ?? draft.projectId, now);
    const projectId = resolvedProject?.id ?? draft.projectId;
    const sectionId = resolvedSection?.id ?? draft.sectionId;
    const anchorTask = anchorTaskId
        ? payload.tasks.find(task => task.id === anchorTaskId && !task.deletedAt) ?? null
        : null;
    const canInsertRelative = Boolean(
        anchorTask &&
        anchorTask.projectId === projectId &&
        anchorTask.sectionId === sectionId &&
        anchorTask.parentTaskId === draft.parentTaskId
    );
    const insertOrder = canInsertRelative
        ? anchorTask!.order + (position === 'after' ? 1 : 0)
        : nextTaskOrder(payload, projectId, sectionId, draft.parentTaskId);
    const nextTasks = canInsertRelative
        ? payload.tasks.map(task => {
            if (
                task.deletedAt ||
                task.projectId !== projectId ||
                task.sectionId !== sectionId ||
                task.parentTaskId !== draft.parentTaskId ||
                task.order < insertOrder
            ) {
                return task;
            }
            return {
                ...task,
                order: task.order + 1,
                updatedAt: now,
            };
        })
        : payload.tasks;
    const task: Task = {
        id: crypto.randomUUID(),
        title: draft.title.trim(),
        description: draft.description.trim(),
        projectId,
        sectionId,
        priority: draft.priority,
        dueAt: draft.dueAt,
        allDay: draft.allDay,
        deadlineAt: draft.deadlineAt,
        deadlineAllDay: draft.deadlineAllDay,
        recurringRule: draft.recurringRule,
        deadlineRecurringRule: draft.deadlineRecurringRule,
        status: 'OPEN',
        completedAt: null,
        parentTaskId: draft.parentTaskId,
        locationId: null,
        locationTriggerType: null,
        order: insertOrder,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    };

    const reminders = desiredReminderDrafts(draft, task).map<Reminder>(reminder => ({
        id: crypto.randomUUID(),
        taskId: task.id,
        type: 'TIME',
        timeAt: reminder.kind === 'ABSOLUTE' ? reminder.timeAt : null,
        offsetMinutes: reminder.kind === 'OFFSET' ? reminder.offsetMinutes : null,
        locationId: null,
        locationTriggerType: null,
        enabled: true,
        ephemeral: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    }));

    return finalizePayload({
        ...payload,
        projects: resolvedProject && !payload.projects.some(project => project.id === resolvedProject.id)
            ? [...payload.projects, resolvedProject]
            : payload.projects,
        sections: resolvedSection && !payload.sections.some(section => section.id === resolvedSection.id)
            ? [...payload.sections, resolvedSection]
            : payload.sections,
        tasks: [...nextTasks, task],
        reminders: [...payload.reminders, ...reminders],
    });
}

export function duplicateTask(payload: SyncPayload, taskId: string): SyncPayload {
    const task = payload.tasks.find(candidate => candidate.id === taskId && !candidate.deletedAt) ?? null;
    if (!task) return payload;

    const duplicateTitle = task.title.endsWith(' (copy)') ? task.title : `${task.title} (copy)`;
    return createTaskRelative(
        payload,
        {
            title: duplicateTitle,
            description: task.description,
            projectId: task.projectId,
            projectName: null,
            sectionId: task.sectionId,
            sectionName: null,
            priority: task.priority,
            dueAt: task.dueAt ?? null,
            allDay: task.allDay,
            deadlineAt: task.deadlineAt ?? null,
            deadlineAllDay: task.deadlineAllDay ?? false,
            recurringRule: task.recurringRule ?? null,
            deadlineRecurringRule: task.deadlineRecurringRule ?? null,
            parentTaskId: task.parentTaskId,
            reminders: getTaskReminderDrafts(payload, task.id),
        },
        task.id,
        'after',
    );
}

export function canReparentTaskAsSubtask(payload: SyncPayload, draggedTaskId: string, parentTaskId: string): boolean {
    const dragged = payload.tasks.find(task => task.id === draggedTaskId && !task.deletedAt) ?? null;
    const parent = payload.tasks.find(task => task.id === parentTaskId && !task.deletedAt) ?? null;

    if (!dragged || !parent) return false;
    if (dragged.status !== 'OPEN' || parent.status !== 'OPEN') return false;
    if (dragged.id === parent.id) return false;
    if (parent.parentTaskId !== null) return false;
    if (dragged.parentTaskId === parent.id) return false;

    return true;
}

export function reparentTaskAsSubtask(payload: SyncPayload, draggedTaskId: string, parentTaskId: string): SyncPayload {
    if (!canReparentTaskAsSubtask(payload, draggedTaskId, parentTaskId)) {
        return payload;
    }

    const now = Date.now();
    const parent = payload.tasks.find(task => task.id === parentTaskId && !task.deletedAt)!;
    const nextOrder = payload.tasks
        .filter(task => task.parentTaskId === parentTaskId && !task.deletedAt && task.id !== draggedTaskId)
        .reduce((max, task) => Math.max(max, task.order), -1) + 1;

    return finalizePayload({
        ...payload,
        tasks: payload.tasks.map(task =>
            task.id === draggedTaskId
                ? {
                    ...task,
                    parentTaskId,
                    projectId: parent.projectId,
                    sectionId: parent.sectionId,
                    order: nextOrder,
                    updatedAt: now,
                }
                : task
        ),
    });
}

export function reorderTask(
    payload: SyncPayload,
    draggedTaskId: string,
    targetTaskId: string,
    position: 'before' | 'after',
): SyncPayload {
    const dragged = payload.tasks.find(task => task.id === draggedTaskId && !task.deletedAt) ?? null;
    const target = payload.tasks.find(task => task.id === targetTaskId && !task.deletedAt) ?? null;
    if (!dragged || !target || dragged.id === target.id || dragged.status !== 'OPEN' || target.status !== 'OPEN') {
        return payload;
    }

    const descendantIds = new Set<string>();
    let parentIds = new Set([draggedTaskId]);
    while (parentIds.size) {
        const children = payload.tasks.filter(task => task.parentTaskId && parentIds.has(task.parentTaskId));
        parentIds = new Set(children.map(task => task.id).filter(id => !descendantIds.has(id)));
        parentIds.forEach(id => descendantIds.add(id));
    }
    if (descendantIds.has(targetTaskId)) return payload;

    const siblings = payload.tasks
        .filter(task =>
            !task.deletedAt &&
            task.status === 'OPEN' &&
            task.id !== draggedTaskId &&
            task.projectId === target.projectId &&
            task.sectionId === target.sectionId &&
            task.parentTaskId === target.parentTaskId
        )
        .sort((left, right) => left.order - right.order || left.createdAt - right.createdAt);
    const targetIndex = siblings.findIndex(task => task.id === targetTaskId);
    if (targetIndex < 0) return payload;

    siblings.splice(targetIndex + (position === 'after' ? 1 : 0), 0, dragged);
    const orderById = new Map(siblings.map((task, index) => [task.id, index]));
    const now = Date.now();

    return finalizePayload({
        ...payload,
        tasks: payload.tasks.map(task => {
            const order = orderById.get(task.id);
            if (order === undefined && !descendantIds.has(task.id)) return task;
            return {
                ...task,
                projectId: target.projectId,
                sectionId: target.sectionId,
                parentTaskId: order === undefined ? task.parentTaskId : target.parentTaskId,
                order: order ?? task.order,
                updatedAt: now,
            };
        }),
    });
}

export function promoteSubtask(payload: SyncPayload, taskId: string): SyncPayload {
    const task = payload.tasks.find(candidate => candidate.id === taskId && !candidate.deletedAt) ?? null;
    if (!task || task.parentTaskId === null) return payload;

    const parent = payload.tasks.find(candidate => candidate.id === task.parentTaskId && !candidate.deletedAt) ?? null;
    if (!parent) return payload;

    const now = Date.now();
    const nextParentTaskId = parent.parentTaskId ?? null;
    const nextOrder = payload.tasks
        .filter(candidate => candidate.parentTaskId === nextParentTaskId && !candidate.deletedAt && candidate.id !== taskId)
        .reduce((max, candidate) => Math.max(max, candidate.order), -1) + 1;

    return finalizePayload({
        ...payload,
        tasks: payload.tasks.map(candidate =>
            candidate.id === taskId
                ? {
                    ...candidate,
                    parentTaskId: nextParentTaskId,
                    projectId: parent.projectId,
                    sectionId: parent.sectionId,
                    order: nextOrder,
                    updatedAt: now,
                }
                : candidate
        ),
    });
}

export function updateTask(payload: SyncPayload, taskId: string, updater: (task: Task) => Task): SyncPayload {
    const nextTasks = payload.tasks.map(task => {
        if (task.id !== taskId) return task;
        const updated = updater(task);
        return {
            ...updated,
            updatedAt: Date.now(),
        };
    });

    return finalizePayload({
        ...payload,
        tasks: nextTasks,
    });
}

export function updateTaskFromDraft(payload: SyncPayload, taskId: string, draft: TaskDraft): SyncPayload {
    const currentTask = payload.tasks.find(task => task.id === taskId && !task.deletedAt);
    if (!currentTask) return payload;

    const now = Date.now();
    const resolvedProject = resolveProject(payload, draft, now);
    const resolvedProjectId = resolvedProject?.id ?? draft.projectId;
    const resolvedSection = resolveSection(payload, draft, resolvedProjectId, now);
    const resolvedSectionId = resolvedSection?.id ?? draft.sectionId;

    const nextTasks = payload.tasks.map(task =>
        task.id === taskId
            ? {
                ...task,
                title: draft.title.trim(),
                description: draft.description.trim(),
                projectId: resolvedProjectId,
                sectionId: resolvedProjectId ? resolvedSectionId : null,
                priority: draft.priority,
                dueAt: draft.dueAt,
                allDay: draft.allDay,
                deadlineAt: draft.deadlineAt,
                deadlineAllDay: draft.deadlineAllDay,
                recurringRule: draft.recurringRule,
                deadlineRecurringRule: draft.deadlineRecurringRule,
                updatedAt: now,
            }
            : task
    );

    const nextReminders = [
        ...payload.reminders.filter(reminder => reminder.taskId !== taskId),
        ...draft.reminders.map<Reminder>(reminder => ({
            id: crypto.randomUUID(),
            taskId,
            type: 'TIME',
            timeAt: reminder.kind === 'ABSOLUTE' ? reminder.timeAt : null,
            offsetMinutes: reminder.kind === 'OFFSET' ? reminder.offsetMinutes : null,
            locationId: null,
            locationTriggerType: null,
            enabled: true,
            ephemeral: false,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
        })),
    ];

    return finalizePayload({
        ...payload,
        projects: resolvedProject && !payload.projects.some(project => project.id === resolvedProject.id)
            ? [...payload.projects, resolvedProject]
            : payload.projects,
        sections: resolvedSection && !payload.sections.some(section => section.id === resolvedSection.id)
            ? [...payload.sections, resolvedSection]
            : payload.sections,
        tasks: nextTasks,
        reminders: nextReminders,
    });
}

export function updateTasks(payload: SyncPayload, taskIds: string[], updater: (task: Task) => Task): SyncPayload {
    if (!taskIds.length) return payload;
    const ids = new Set(taskIds);
    const now = Date.now();
    const nextTasks = payload.tasks.map(task => {
        if (!ids.has(task.id) || task.deletedAt) return task;
        const updated = updater(task);
        return {
            ...updated,
            updatedAt: now,
        };
    });

    return finalizePayload({
        ...payload,
        tasks: nextTasks,
    });
}

// Only the requested status is optimistic. The server returns related tasks and reminders together.
export function toggleTaskCompletion(payload: SyncPayload, taskId: string): SyncPayload {
    const task = payload.tasks.find(candidate => candidate.id === taskId && !candidate.deletedAt);
    if (!task) return payload;
    const completing = task.status !== 'COMPLETED';
    return updateTask(payload, taskId, current => ({
        ...current,
        status: completing ? 'COMPLETED' : 'OPEN',
        completedAt: completing ? Date.now() : null,
    }));
}

export function archiveTask(payload: SyncPayload, taskId: string): SyncPayload {
    return updateTask(payload, taskId, task => ({
        ...task,
        status: task.status === 'ARCHIVED' ? 'OPEN' : 'ARCHIVED',
    }));
}

export function rescheduleTasksToDate(payload: SyncPayload, taskIds: string[], dueAt: number | null): SyncPayload {
    return updateTasks(payload, taskIds, task => ({
        ...task,
        dueAt,
        allDay: dueAt === null ? false : startOfDay(dueAt).getTime() === dueAt,
    }));
}

export function postponeTasks(payload: SyncPayload, taskIds: string[], now: number = Date.now()): SyncPayload {
    return updateTasks(payload, taskIds, task => ({
        ...task,
        dueAt: getTaskPostponeDueAt(task, now),
        allDay: true,
    }));
}

export function moveTasksToProject(payload: SyncPayload, taskIds: string[], projectId: string | null): SyncPayload {
    return updateTasks(payload, taskIds, task => ({
        ...task,
        projectId,
        sectionId: null,
    }));
}

export function moveTasksToSection(payload: SyncPayload, taskIds: string[], sectionId: string | null): SyncPayload {
    if (!taskIds.length) return payload;
    const section = sectionId
        ? payload.sections.find(candidate => candidate.id === sectionId && !candidate.deletedAt) ?? null
        : null;

    return updateTasks(payload, taskIds, task => ({
        ...task,
        projectId: section ? section.projectId : task.projectId,
        sectionId: section?.id ?? null,
        parentTaskId: task.parentTaskId,
    }));
}

export function setPriorityForTasks(payload: SyncPayload, taskIds: string[], priority: Priority): SyncPayload {
    return updateTasks(payload, taskIds, task => ({
        ...task,
        priority,
    }));
}

export function deleteTasks(payload: SyncPayload, taskIds: string[]): SyncPayload {
    if (!taskIds.length) return payload;
    const ids = new Set(taskIds);
    const now = Date.now();
    return finalizePayload({
        ...payload,
        tasks: payload.tasks.map(task =>
            ids.has(task.id) && !task.deletedAt
                ? {
                    ...task,
                    deletedAt: now,
                    updatedAt: now,
                }
                : task
        ),
        reminders: payload.reminders.filter(reminder => !ids.has(reminder.taskId)),
    });
}

export function createProject(payload: SyncPayload, name: string, projectId: string = crypto.randomUUID()): SyncPayload {
    const now = Date.now();
    const project: Project = {
        id: projectId,
        name: name.trim(),
        color: '#EE6A3C',
        favorite: false,
        order: nextProjectOrder(payload),
        archived: false,
        viewPreference: 'BOARD',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    };

    return finalizePayload({
        ...payload,
        projects: [...payload.projects, project],
    });
}

export function updateProject(payload: SyncPayload, projectId: string, updater: (project: Project) => Project): SyncPayload {
    return finalizePayload({
        ...payload,
        projects: payload.projects.map(project =>
            project.id === projectId
                ? {
                    ...updater(project),
                    updatedAt: Date.now(),
                }
                : project
        ),
    });
}

export function deleteProject(payload: SyncPayload, projectId: string): SyncPayload {
    const now = Date.now();
    const taskIds = payload.tasks.filter(task => task.projectId === projectId && !task.deletedAt).map(task => task.id);

    return finalizePayload({
        ...payload,
        projects: payload.projects.map(project =>
            project.id === projectId
                ? { ...project, deletedAt: now, updatedAt: now }
                : project
        ),
        sections: payload.sections.map(section =>
            section.projectId === projectId
                ? { ...section, deletedAt: now, updatedAt: now }
                : section
        ),
        tasks: payload.tasks.map(task =>
            task.projectId === projectId
                ? { ...task, deletedAt: now, updatedAt: now }
                : task
        ),
        reminders: payload.reminders.filter(reminder => !taskIds.includes(reminder.taskId)),
    });
}

export function createSection(payload: SyncPayload, projectId: string, name: string): SyncPayload {
    const now = Date.now();
    const section: Section = {
        id: crypto.randomUUID(),
        projectId,
        name: name.trim(),
        order: nextSectionOrder(payload, projectId),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    };

    return finalizePayload({
        ...payload,
        sections: [...payload.sections, section],
    });
}

export function updateSection(payload: SyncPayload, sectionId: string, updater: (section: Section) => Section): SyncPayload {
    return finalizePayload({
        ...payload,
        sections: payload.sections.map(section =>
            section.id === sectionId
                ? {
                    ...updater(section),
                    updatedAt: Date.now(),
                }
                : section
        ),
    });
}

export function deleteSection(payload: SyncPayload, sectionId: string): SyncPayload {
    const now = Date.now();
    return finalizePayload({
        ...payload,
        sections: payload.sections.map(section =>
            section.id === sectionId
                ? { ...section, deletedAt: now, updatedAt: now }
                : section
        ),
        tasks: payload.tasks.map(task =>
            task.sectionId === sectionId
                ? { ...task, sectionId: null, updatedAt: now }
                : task
        ),
    });
}

function getOpenTasks(payload: SyncPayload): Task[] {
    return payload.tasks.filter(task => !task.deletedAt && task.status === 'OPEN');
}

function getCompletedTasks(payload: SyncPayload): Task[] {
    return payload.tasks.filter(task => !task.deletedAt && task.status === 'COMPLETED');
}

function compareTasks(left: Task, right: Task): number {
    const leftDue = left.dueAt ?? Number.MAX_SAFE_INTEGER;
    const rightDue = right.dueAt ?? Number.MAX_SAFE_INTEGER;
    if (leftDue !== rightDue) return leftDue - rightDue;
    if (left.order !== right.order) return left.order - right.order;
    return left.title.localeCompare(right.title);
}

function compareTaskOrder(left: Task, right: Task): number {
    return left.order - right.order || left.title.localeCompare(right.title);
}

function finalizePayload(payload: SyncPayload): SyncPayload {
    return {
        ...payload,
        exportedAt: Date.now(),
        payloadId: crypto.randomUUID(),
        source: 'web',
    };
}

export function getTaskPostponeDueAt(task: Task, now: number): number {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const next = nextOccurrence(task, now, zone);
    if (next?.dueAt != null) return startOfDay(next.dueAt).getTime();
    return addDays(startOfDay(now), 1).getTime();
}

function nextProjectOrder(payload: SyncPayload): number {
    return payload.projects.reduce((max, project) => Math.max(max, project.order), -1) + 1;
}

function nextSectionOrder(payload: SyncPayload, projectId: string): number {
    return payload.sections
        .filter(section => section.projectId === projectId && !section.deletedAt)
        .reduce((max, section) => Math.max(max, section.order), -1) + 1;
}

function nextTaskOrder(
    payload: SyncPayload,
    projectId: string | null,
    sectionId: string | null,
    parentTaskId: string | null,
): number {
    return payload.tasks
        .filter(task =>
            task.projectId === projectId &&
            task.sectionId === sectionId &&
            task.parentTaskId === parentTaskId &&
            !task.deletedAt
        )
        .reduce((max, task) => Math.max(max, task.order), -1) + 1;
}

function resolveProject(payload: SyncPayload, draft: TaskDraft, now: number): Project | null {
    if (draft.projectId) {
        return payload.projects.find(project => project.id === draft.projectId && !project.deletedAt && !project.archived) ?? null;
    }

    const projectName = draft.projectName?.trim();
    if (!projectName) return null;

    const existing = payload.projects.find(project =>
        !project.deletedAt &&
        !project.archived &&
        project.name.localeCompare(projectName, undefined, { sensitivity: 'base' }) === 0
    );
    if (existing) return existing;

    return {
        id: crypto.randomUUID(),
        name: projectName,
        color: '#EE6A3C',
        favorite: false,
        order: nextProjectOrder(payload),
        archived: false,
        viewPreference: 'BOARD',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    };
}

function resolveSection(payload: SyncPayload, draft: TaskDraft, projectId: string | null, now: number): Section | null {
    if (!projectId) return null;
    if (draft.sectionId) {
        return payload.sections.find(section => section.id === draft.sectionId && !section.deletedAt) ?? null;
    }

    const sectionName = draft.sectionName?.trim();
    if (!sectionName) return null;

    const existing = payload.sections.find(section =>
        section.projectId === projectId &&
        !section.deletedAt &&
        section.name.localeCompare(sectionName, undefined, { sensitivity: 'base' }) === 0
    );
    if (existing) return existing;

    return {
        id: crypto.randomUUID(),
        projectId,
        name: sectionName,
        order: nextSectionOrder(payload, projectId),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    };
}

function desiredReminderDrafts(draft: TaskDraft, task: Task): TaskReminderDraft[] {
    if (draft.reminders.length) {
        return draft.reminders;
    }

    if (task.dueAt !== null && !task.allDay) {
        return [{ kind: 'ABSOLUTE', timeAt: task.dueAt }];
    }

    return [];
}

function compareReminders(left: Reminder, right: Reminder): number {
    const leftRank = left.timeAt !== null ? 0 : 1;
    const rightRank = right.timeAt !== null ? 0 : 1;
    if (leftRank !== rightRank) return leftRank - rightRank;
    if (left.timeAt !== right.timeAt) return (left.timeAt ?? 0) - (right.timeAt ?? 0);
    if (left.offsetMinutes !== right.offsetMinutes) return (left.offsetMinutes ?? 0) - (right.offsetMinutes ?? 0);
    return left.createdAt - right.createdAt;
}

function createFilterPredicate(filters: Set<SearchFilter>, reminderTaskIds: Set<string>, now: number) {
    if (!filters.size || filters.has('ALL')) return () => true;

    const active = Array.from(filters);
    const todayStart = startOfDay(now).getTime();
    const todayEnd = endOfDay(now).getTime();
    const weekInterval = resolveWeekInterval(now);

    return (task: Task) => active.every(filter => {
        switch (filter) {
            case 'OVERDUE':
                return task.dueAt !== null && task.dueAt < todayStart;
            case 'TODAY':
                return task.dueAt !== null && task.dueAt >= todayStart && task.dueAt <= todayEnd;
            case 'THIS_WEEK':
                return task.dueAt !== null && task.dueAt >= weekInterval.start && task.dueAt <= weekInterval.end;
            case 'HIGH_PRIORITY':
                return HIGH_PRIORITIES.includes(task.priority);
            case 'INBOX':
                return task.projectId === null;
            case 'NO_DUE':
                return task.dueAt === null;
            case 'HAS_DEADLINE':
                return task.deadlineAt !== null;
            case 'NO_DEADLINE':
                return task.deadlineAt === null;
            case 'RECURRING':
                return task.recurringRule !== null || task.deadlineRecurringRule !== null;
            case 'HAS_REMINDER':
                return reminderTaskIds.has(task.id);
            case 'ARCHIVED':
                return task.status === 'ARCHIVED';
            case 'ALL':
            default:
                return true;
        }
    });
}
