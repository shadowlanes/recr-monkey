import { GoogleApiError, type GoogleTask, type TaskFields, type TasksApi } from '../../google/GoogleTasksClient.ts';

/** A Google account's task lists, in memory. */
export class FakeTasks implements TasksApi {
  readonly lists = new Map<string, { title: string; tasks: (GoogleTask & { date?: string })[] }>();
  /** Every change made through the API, such as "create" or "update". */
  readonly writes: string[] = [];
  #nextId = 1;

  async findOrCreateList(title: string) {
    for (const [id, list] of this.lists) if (list.title === title) return id;
    const id = `list-${this.#nextId++}`;
    this.lists.set(id, { title, tasks: [] });
    return id;
  }

  async listTasks(listId: string) {
    return this.#list(listId).tasks.map((task) => ({ ...task }));
  }

  async createTask(listId: string, fields: TaskFields, after?: string) {
    this.writes.push('create');
    const id = `task-${this.#nextId++}`;
    const task = { id, status: 'needsAction' as const, webViewLink: `https://tasks.test/${id}`, ...fields };
    const tasks = this.#list(listId).tasks;
    tasks.splice(tasks.findIndex((other) => other.id === after) + 1, 0, task);
    return task;
  }

  async updateTask(listId: string, taskId: string, { done, ...fields }: TaskFields) {
    this.writes.push('update');
    const task = this.#list(listId).tasks.find(({ id, deleted }) => id === taskId && !deleted);
    if (!task) throw new GoogleApiError(404, 'no task');
    Object.assign(task, fields);
    if (done !== undefined) task.status = done ? 'completed' : 'needsAction';
  }

  async deleteTask(listId: string, taskId: string) {
    this.writes.push('delete');
    const tasks = this.#list(listId).tasks;
    const index = tasks.findIndex(({ id }) => id === taskId);
    if (index < 0) throw new GoogleApiError(404, 'no task');
    tasks.splice(index, 1);
  }

  /** The tasks left, as [title, date, ticked]. */
  get shown() {
    return [...this.lists.values()].flatMap(({ tasks }) =>
      tasks.filter((task) => !task.deleted).map((task) => [task.title, task.date, task.status === 'completed']),
    );
  }

  /** The task whose title starts so, to change as the user would. */
  task(title: string) {
    const found = [...this.lists.values()].flatMap(({ tasks }) => tasks).find((task) => task.title?.startsWith(title));
    if (!found) throw new Error(`No task "${title}"`);
    return found;
  }

  #list(id: string) {
    const list = this.lists.get(id);
    if (!list) throw new GoogleApiError(404, 'no list');
    return list;
  }
}
