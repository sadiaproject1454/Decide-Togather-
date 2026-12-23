export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      action_items: {
        Row: {
          assigned_to: string | null
          created_at: string
          created_by: string | null
          decision_id: number
          description: string
          due_date: string | null
          id: number
          priority: string
          status: string
          title: string
          updated_at: string
          workspace_id: number
        }
        Insert: {
          assigned_to?: string | null
          created_at?: string
          created_by?: string | null
          decision_id: number
          description?: string
          due_date?: string | null
          id?: never
          priority?: string
          status?: string
          title: string
          updated_at?: string
          workspace_id: number
        }
        Update: {
          assigned_to?: string | null
          created_at?: string
          created_by?: string | null
          decision_id?: number
          description?: string
          due_date?: string | null
          id?: never
          priority?: string
          status?: string
          title?: string
          updated_at?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "action_items_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_items_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_items_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "action_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_activities: {
        Row: {
          activity_type: string
          actor_id: string | null
          created_at: string
          decision_id: number
          id: number
          metadata: Json
          summary: string
          workspace_id: number
        }
        Insert: {
          activity_type: string
          actor_id?: string | null
          created_at?: string
          decision_id: number
          id?: never
          metadata?: Json
          summary: string
          workspace_id: number
        }
        Update: {
          activity_type?: string
          actor_id?: string | null
          created_at?: string
          decision_id?: number
          id?: never
          metadata?: Json
          summary?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "decision_activities_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_activities_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_activities_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "decision_activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_finalizations: {
        Row: {
          created_at: string
          decision_id: number
          explanation: string
          finalized_at: string
          finalized_by: string | null
          id: number
          is_active: boolean
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          selected_option_id: number | null
          selected_option_label: string
          workspace_id: number
        }
        Insert: {
          created_at?: string
          decision_id: number
          explanation: string
          finalized_at?: string
          finalized_by?: string | null
          id?: never
          is_active?: boolean
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          selected_option_id?: number | null
          selected_option_label: string
          workspace_id: number
        }
        Update: {
          created_at?: string
          decision_id?: number
          explanation?: string
          finalized_at?: string
          finalized_by?: string | null
          id?: never
          is_active?: boolean
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          selected_option_id?: number | null
          selected_option_label?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "decision_finalizations_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_finalizations_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "decision_finalizations_finalized_by_fkey"
            columns: ["finalized_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_finalizations_reopened_by_fkey"
            columns: ["reopened_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_finalizations_selected_option_id_fkey"
            columns: ["selected_option_id"]
            isOneToOne: false
            referencedRelation: "decision_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_finalizations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_option_points: {
        Row: {
          content: string
          created_at: string
          created_by: string
          decision_id: number
          decision_option_id: number
          id: number
          type: string
          updated_at: string
          workspace_id: number
        }
        Insert: {
          content: string
          created_at?: string
          created_by: string
          decision_id: number
          decision_option_id: number
          id?: never
          type: string
          updated_at?: string
          workspace_id: number
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string
          decision_id?: number
          decision_option_id?: number
          id?: never
          type?: string
          updated_at?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "decision_option_points_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_option_points_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_option_points_decision_option_id_fkey"
            columns: ["decision_option_id"]
            isOneToOne: false
            referencedRelation: "decision_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_option_points_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dop_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "dop_option_decision_fkey"
            columns: ["decision_option_id", "decision_id"]
            isOneToOne: false
            referencedRelation: "decision_options"
            referencedColumns: ["id", "decision_id"]
          },
        ]
      }
      decision_options: {
        Row: {
          created_at: string
          decision_id: number
          id: number
          label: string
          legacy_votes?: number
          votes: number
        }
        Insert: {
          created_at?: string
          decision_id: number
          id?: never
          label: string
          legacy_votes?: number
          votes?: number
        }
        Update: {
          created_at?: string
          decision_id?: number
          id?: never
          label?: string
          legacy_votes?: number
          votes?: number
        }
        Relationships: [
          {
            foreignKeyName: "decision_options_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_votes: {
        Row: {
          created_at: string
          decision_id: number
          id: number
          option_id: number
          updated_at: string
          user_id: string
          workspace_id: number
        }
        Insert: {
          created_at?: string
          decision_id: number
          id?: never
          option_id: number
          updated_at?: string
          user_id: string
          workspace_id: number
        }
        Update: {
          created_at?: string
          decision_id?: number
          id?: never
          option_id?: number
          updated_at?: string
          user_id?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "decision_votes_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_votes_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "decision_votes_option_decision_fkey"
            columns: ["option_id", "decision_id"]
            isOneToOne: false
            referencedRelation: "decision_options"
            referencedColumns: ["id", "decision_id"]
          },
          {
            foreignKeyName: "decision_votes_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "decision_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_votes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      decisions: {
        Row: {
          created_at: string
          created_by: string
          deadline: string | null
          description: string
          id: number
          status: string
          title: string
          workspace_id: number
        }
        Insert: {
          created_at?: string
          created_by: string
          deadline?: string | null
          description?: string
          id?: never
          status?: string
          title: string
          workspace_id: number
        }
        Update: {
          created_at?: string
          created_by?: string
          deadline?: string | null
          description?: string
          id?: never
          status?: string
          title?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "decisions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      evidence: {
        Row: {
          created_at: string
          created_by: string
          decision_id: number
          description: string | null
          id: number
          source_urls: string[]
          title: string
          updated_at: string
          workspace_id: number
        }
        Insert: {
          created_at?: string
          created_by: string
          decision_id: number
          description?: string | null
          id?: never
          source_urls?: string[]
          title: string
          updated_at?: string
          workspace_id: number
        }
        Update: {
          created_at?: string
          created_by?: string
          decision_id?: number
          description?: string | null
          id?: never
          source_urls?: string[]
          title?: string
          updated_at?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "evidence_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "evidence_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          in_app_decision_finalizations: boolean
          in_app_invitations: boolean
          in_app_new_decisions: boolean
          in_app_task_assignments: boolean
          in_app_task_reminders: boolean
          in_app_voting_reminders: boolean
          reminder_lead_hours: number
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          in_app_decision_finalizations?: boolean
          in_app_invitations?: boolean
          in_app_new_decisions?: boolean
          in_app_task_assignments?: boolean
          in_app_task_reminders?: boolean
          in_app_voting_reminders?: boolean
          reminder_lead_hours?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          in_app_decision_finalizations?: boolean
          in_app_invitations?: boolean
          in_app_new_decisions?: boolean
          in_app_task_assignments?: boolean
          in_app_task_reminders?: boolean
          in_app_voting_reminders?: boolean
          reminder_lead_hours?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          action_item_id: number | null
          actor_id: string | null
          body: string
          created_at: string
          decision_id: number | null
          dedupe_key: string | null
          id: number
          invitation_id: number | null
          metadata: Record<string, unknown>
          notification_type: string
          read_at: string | null
          recipient_id: string
          target_path: string
          title: string
          workspace_id: number | null
        }
        Insert: {
          action_item_id?: number | null
          actor_id?: string | null
          body?: string
          created_at?: string
          decision_id?: number | null
          dedupe_key?: string | null
          id?: never
          invitation_id?: number | null
          metadata?: Record<string, unknown>
          notification_type: string
          read_at?: string | null
          recipient_id: string
          target_path?: string
          title: string
          workspace_id?: number | null
        }
        Update: {
          action_item_id?: number | null
          actor_id?: string | null
          body?: string
          created_at?: string
          decision_id?: number | null
          dedupe_key?: string | null
          id?: never
          invitation_id?: number | null
          metadata?: Record<string, unknown>
          notification_type?: string
          read_at?: string | null
          recipient_id?: string
          target_path?: string
          title?: string
          workspace_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_action_item_id_fkey"
            columns: ["action_item_id"]
            isOneToOne: false
            referencedRelation: "action_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_decision_workspace_fkey"
            columns: ["decision_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "notifications_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "workspace_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_url: string | null
          bio: string
          created_at: string
          email: string
          full_name: string
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          bio?: string
          created_at?: string
          email: string
          full_name?: string
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          bio?: string
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      workspace_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          expires_at: string;
          id: number;
          invited_by: string | null;
          invited_email: string;
          revoked_at: string | null;
          revoked_by: string | null;
          role: string;
          status: string;
          token_hash: string;
          workspace_id: number;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: never;
          invited_by?: string | null;
          invited_email: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role?: string;
          status?: string;
          token_hash: string;
          workspace_id: number;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: never;
          invited_by?: string | null;
          invited_email?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role?: string;
          status?: string;
          token_hash?: string;
          workspace_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_invitations_accepted_by_fkey";
            columns: ["accepted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workspace_invitations_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workspace_invitations_revoked_by_fkey";
            columns: ["revoked_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workspace_invitations_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_members: {
        Row: {
          id: number
          joined_at: string
          role: string
          user_id: string
          workspace_id: number
        }
        Insert: {
          id?: never
          joined_at?: string
          role?: string
          user_id: string
          workspace_id: number
        }
        Update: {
          id?: never
          joined_at?: string
          role?: string
          user_id?: string
          workspace_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          description: string
          id: number
          name: string
          owner_id: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: never
          name: string
          owner_id: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: never
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_workspace_invitation: {
        Args: { p_token_hash: string };
        Returns: {
          joined_now: boolean;
          role: string;
          workspace_id: number;
          workspace_name: string;
        }[];
      };
      add_workspace_member_by_email: {
        Args: { p_email: string; p_role?: string; p_workspace_id: number };
        Returns: {
          id: number;
          joined_at: string;
          role: string;
          user_id: string;
          workspace_id: number;
        }[];
      };
      cast_decision_vote: {
        Args: { p_option_id: number };
        Returns: {
          decision_id: number;
          option_id: number;
          option_votes: number;
          previous_option_id: number | null;
          total_votes: number;
          vote_changed: boolean;
        }[];
      };
      finalize_decision: {
        Args: {
          p_decision_id: number;
          p_explanation: string;
          p_option_id: number;
        };
        Returns: {
          decision_id: number;
          explanation: string;
          finalization_id: number;
          finalized_at: string;
          finalized_by: string | null;
          selected_option_id: number | null;
          selected_option_label: string;
          workspace_id: number;
        }[];
      };
      get_workspace_invitation_summary: {
        Args: { p_token_hash: string };
        Returns: {
          already_member: boolean;
          expires_at: string | null;
          invitation_state: string;
          role: string | null;
          workspace_name: string | null;
        }[];
      };
      increment_option_vote: { Args: { p_option_id: number }; Returns: number };
      mark_all_notifications_read: {
        Args: Record<string, never>;
        Returns: number;
      };
      reopen_decision: {
        Args: {
          p_decision_id: number;
          p_next_status?: string;
          p_reason: string;
        };
        Returns: {
          decision_id: number;
          finalization_id: number | null;
          next_status: string;
          reopened_at: string;
          reopened_by: string | null;
          workspace_id: number;
        }[];
      };
      sync_my_deadline_reminders: {
        Args: Record<string, never>;
        Returns: number;
      };
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
