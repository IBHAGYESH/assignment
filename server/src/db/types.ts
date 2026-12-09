import type { Generated } from 'kysely';

export interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  created_at: Date;
  updated_at: Date;
}

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  created_at: Date;
  updated_at: Date;
}

export interface MembershipRow {
  id: string;
  organization_id: string;
  user_id: string;
  role: string;
  created_at: Date;
  updated_at: Date;
  removed_at: Date | null;
}

export interface ProjectRow {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface TaskStatusRow {
  id: string;
  organization_id: string;
  project_id: string;
  name: string;
  category: string;
  position: number;
  is_default: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface TaskRow {
  id: string;
  organization_id: string;
  project_id: string;
  status_id: string;
  title: string;
  description: string | null;
  priority: string;
  assignee_membership_id: string | null;
  created_by_membership_id: string | null;
  due_date: string | null;
  position: number;
  created_at: Date;
  updated_at: Date;
}

export interface CommentRow {
  id: Generated<string>;
  organization_id: string;
  task_id: string;
  author_membership_id: string | null;
  body: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
}

export interface WorkspaceSettingsRow {
  organization_id: string;
  timezone: string;
  created_at: Date;
  updated_at: Date;
}

export interface Database {
  organizations: OrganizationRow;
  users: UserRow;
  memberships: MembershipRow;
  projects: ProjectRow;
  task_statuses: TaskStatusRow;
  tasks: TaskRow;
  comments: CommentRow;
  workspace_settings: WorkspaceSettingsRow;
}
