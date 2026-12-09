import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildSchema,
  isEnumType,
  isInputObjectType,
  isObjectType
} from 'graphql';

const schema = buildSchema(
  readFileSync(path.resolve(__dirname, '../src/graphql/schema.graphql'), 'utf8')
);

describe('Task 2.1 GraphQL type definitions', () => {
  test('exposes the trimmed task board API types', () => {
    const expectedTypes = [
      'User',
      'Membership',
      'Project',
      'TaskStatus',
      'Task',
      'TaskEdge',
      'PageInfo',
      'TaskConnection',
      'TaskFilterInput',
      'StatusCount',
      'AssigneeCount',
      'PriorityCount',
      'TaskSummary',
      'Comment',
      'AddCommentInput'
    ];

    for (const typeName of expectedTypes) {
      expect(schema.getType(typeName)).toBeDefined();
    }

    for (const removedType of [
      'Organization',
      'WorkspaceSettings',
      'Label',
      'TaskLabel',
      'ActivityEvent',
      'ActivityType',
      'JSON'
    ]) {
      expect(schema.getType(removedType)).toBeUndefined();
    }
  });

  test('defines the required enums', () => {
    const roleType = schema.getType('OrgRole');
    const priorityType = schema.getType('TaskPriority');
    const categoryType = schema.getType('StatusCategory');

    expect(isEnumType(roleType) && roleType.getValues().map((value) => value.name)).toEqual([
      'OWNER',
      'ADMIN',
      'MEMBER',
      'VIEWER'
    ]);
    expect(
      isEnumType(priorityType) && priorityType.getValues().map((value) => value.name)
    ).toEqual(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
    expect(
      isEnumType(categoryType) && categoryType.getValues().map((value) => value.name)
    ).toEqual(['BACKLOG', 'ACTIVE', 'COMPLETED', 'CANCELLED']);
  });

  test('keeps Task trimmed and exposes position for ordering', () => {
    const taskType = schema.getType('Task');

    expect(isObjectType(taskType)).toBe(true);

    if (!isObjectType(taskType)) {
      return;
    }

    const fields = Object.keys(taskType.getFields());
    expect(fields).toEqual([
      'id',
      'organizationId',
      'project',
      'status',
      'title',
      'description',
      'priority',
      'assignee',
      'dueDate',
      'position',
      'createdAt',
      'updatedAt'
    ]);
    expect(fields).not.toContain('labels');
    expect(fields).not.toContain('comments');
    expect(fields).not.toContain('activity');
  });

  test('exposes only the queries and inputs needed by Tasks 2.1 and 2.2', () => {
    const queryType = schema.getQueryType();

    expect(queryType).toBeDefined();
    expect(schema.getMutationType()).toBeDefined();

    const queries = queryType?.getFields() ?? {};
    expect(Object.keys(queries)).toEqual([
      'me',
      'tasks',
      'taskSummary',
      'taskColumn',
      'currentMembership',
      'comments'
    ]);
    const mutations = schema.getMutationType()?.getFields() ?? {};
    expect(Object.keys(mutations)).toEqual(['moveTask', 'addComment']);

    const tasksArgs = queries.tasks?.args ?? [];
    const taskSummaryArgs = queries.taskSummary?.args ?? [];
    expect(tasksArgs.map((arg) => arg.name)).toEqual([
      'organizationId',
      'projectId',
      'filter',
      'first',
      'after'
    ]);
    expect(taskSummaryArgs.map((arg) => arg.name)).toEqual([
      'organizationId',
      'projectId'
    ]);
    expect(tasksArgs[0]?.type.toString()).toBe('ID!');
    expect(tasksArgs[1]?.type.toString()).toBe('ID');
    expect(tasksArgs[2]?.type.toString()).toBe('TaskFilterInput');
    expect(tasksArgs[3]?.type.toString()).toBe('Int');
    expect(tasksArgs[4]?.type.toString()).toBe('String');

    const filterType = schema.getType('TaskFilterInput');
    expect(isInputObjectType(filterType)).toBe(true);

    if (isInputObjectType(filterType)) {
      expect(Object.keys(filterType.getFields())).toEqual([
        'statusIds',
        'assigneeMembershipIds',
        'priorities',
        'dueDateFrom',
        'dueDateTo'
      ]);
    }
  });
});
