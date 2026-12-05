import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildSchema, isEnumType } from 'graphql';

const schema = buildSchema(
  readFileSync(path.resolve(__dirname, '../src/graphql/schema.graphql'), 'utf8')
);

describe('Task 1.1 GraphQL type definitions', () => {
  test('defines the tenancy, project, task, comment, and activity types', () => {
    const expectedTypes = [
      'Organization',
      'WorkspaceSettings',
      'User',
      'Membership',
      'Project',
      'TaskStatus',
      'Label',
      'Task',
      'TaskLabel',
      'Comment',
      'ActivityEvent'
    ];

    for (const typeName of expectedTypes) {
      expect(schema.getType(typeName)).toBeDefined();
    }
  });

  test('defines the required enums', () => {
    const roleType = schema.getType('OrgRole');
    const priorityType = schema.getType('TaskPriority');
    const categoryType = schema.getType('StatusCategory');
    const activityType = schema.getType('ActivityType');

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
    expect(
      isEnumType(activityType) && activityType.getValues().map((value) => value.name)
    ).toContain('TASK_STATUS_CHANGED');
  });

  test('keeps Task free of drag-and-drop ordering fields', () => {
    const taskType = schema.getType('Task');

    expect(taskType).toBeDefined();
    expect(taskType?.toString()).not.toContain('position');
    expect(taskType?.toString()).not.toContain('sortOrder');
  });

  test('exposes only the minimal root query surface for Task 1.1', () => {
    const queryType = schema.getQueryType();

    expect(queryType).toBeDefined();
    expect(Object.keys(queryType?.getFields() ?? {})).toEqual([
      'me',
      'organization',
      'project',
      'task'
    ]);
    expect(schema.getMutationType()).toBeUndefined();
  });
});
