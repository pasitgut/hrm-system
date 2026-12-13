export interface Employee {
  id: string;
  name: string;
  position: string;
  department: string;
  active: boolean;
}
export interface Participant {
  id: string;
  meeting_id: string;
  employee_id: string;
  name: string;
  position: string;
  checked_in_at: string | null;
}
export interface Meeting {
  id: string;
  title: string;
  notes: string;
  next_meeting_note: string;
  starts_at: string;
  created_at: string;
  location: string;
  chair: string;
  owner_id?: string | null;
  owner_user_id?: string | null;
  owner_name: string;
  state: "scheduled" | "active" | "completed";
  registration_open: boolean;
  share_token: string;
  demo: boolean;
  participant_count: number;
  attended_count: number;
  topic_count: number;
}
export interface Topic {
  id: string;
  participant_id: string;
  title: string;
  details: string;
  resolution: string;
  status: "pending" | "approved" | "followup";
  source: string;
  created_at: string;
  proposer_name: string;
  proposer_position: string;
}
export interface Suggestion {
  id: string;
  participant_id: string;
  topic_id: string | null;
  content: string;
  author_name: string;
  topic_title: string | null;
}
export interface Evaluation {
  id: string;
  participant_id: string;
  name: string;
  position: string;
  score: number;
  preparation?: number | null;
  participation?: number | null;
  quality?: number | null;
  punctuality?: number | null;
  comment: string;
}
export interface MeetingData {
  meeting: Meeting;
  participants: Participant[];
  topics: Topic[];
  suggestions: Suggestion[];
  evaluations: Evaluation[];
}
export interface MeetingUser {
  id: string;
  name: string;
  email?: string;
  role: string;
  isSystemAdmin: boolean;
  canViewMeetings: boolean;
  canManageMeetings: boolean;
  canEvaluate: boolean;
  canViewFeedback: boolean;
  canManageFeedback: boolean;
  canViewEmployees: boolean;
  canManageUsers: boolean;
  baseUrl?: string;
}
