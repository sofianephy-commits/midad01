export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      page_elements: {
        Row: {
          created_by: string
          data: NonNullable<Json>
          element_id: string
          page_id: string
          room_id: string
          updated_at: string
          updated_by: string
          version: number
          version_nonce: number
        }
        ComputedFields: never
        Insert: {
          created_by: string
          data: NonNullable<Json>
          element_id: string
          page_id: string
          room_id: string
          updated_at?: string
          updated_by: string
          version: number
          version_nonce?: number
        }
        Update: {
          created_by?: string
          data?: NonNullable<Json>
          element_id?: string
          page_id?: string
          room_id?: string
          updated_at?: string
          updated_by?: string
          version?: number
          version_nonce?: number
        }
        Relationships: [
          {
            foreignKeyName: "page_elements_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "room_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_elements_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
        }
        Relationships: []
      }
      room_access: {
        Row: {
          access_code: string
          room_id: string
        }
        ComputedFields: never
        Insert: {
          access_code: string
          room_id: string
        }
        Update: {
          access_code?: string
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_access_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_members: {
        Row: {
          hand_raised_at: string | null
          joined_at: string
          perms: NonNullable<Json>
          role: string
          room_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hand_raised_at?: string | null
          joined_at?: string
          perms?: NonNullable<Json>
          role?: string
          room_id: string
          status?: string
          user_id: string
        }
        Update: {
          hand_raised_at?: string | null
          joined_at?: string
          perms?: NonNullable<Json>
          role?: string
          room_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_members_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      room_messages: {
        Row: {
          body: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          room_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          room_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_messages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      room_pages: {
        Row: {
          created_at: string
          created_by: string
          deleted_at: string | null
          id: string
          name: string
          position: number
          room_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          deleted_at?: string | null
          id?: string
          name: string
          position?: number
          room_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          id?: string
          name?: string
          position?: number
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_pages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      rooms: {
        Row: {
          chat_enabled: boolean
          created_at: string
          force_follow: boolean
          has_code: boolean
          id: string
          invite_token: string
          is_locked: boolean
          is_private: boolean
          name: string
          owner_id: string
          presenter_id: string | null
          session_active: boolean
          tools_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          chat_enabled?: boolean
          created_at?: string
          force_follow?: boolean
          has_code?: boolean
          id?: string
          invite_token?: string
          is_locked?: boolean
          is_private?: boolean
          name: string
          owner_id: string
          presenter_id?: string | null
          session_active?: boolean
          tools_enabled?: boolean
        }
        Update: {
          chat_enabled?: boolean
          created_at?: string
          force_follow?: boolean
          has_code?: boolean
          id?: string
          invite_token?: string
          is_locked?: boolean
          is_private?: boolean
          name?: string
          owner_id?: string
          presenter_id?: string | null
          session_active?: boolean
          tools_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "rooms_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assert_can_manage: {
        Args: { _room: string; _user: string }
        Returns: string
      }
      can_use_room_topic: {
        Args: { _send: boolean; _topic: string }
        Returns: boolean
      }
      delete_message: { Args: { _id: string }; Returns: undefined }
      enter_room: { Args: { _code?: string; _token: string }; Returns: Json }
      is_room_manager: { Args: { _room: string }; Returns: boolean }
      join_room: { Args: { _token: string }; Returns: string }
      member_can: { Args: { _perm: string; _room: string }; Returns: boolean }
      room_role_rank: { Args: { _role: string }; Returns: number }
      save_elements: {
        Args: { _elements: Json; _page_id: string }
        Returns: number
      }
      send_message: { Args: { _body: string; _room: string }; Returns: string }
      set_hand: {
        Args: { _raised: boolean; _room: string; _user: string }
        Returns: undefined
      }
      set_member_perms: {
        Args: { _perms: Json; _room: string; _user: string }
        Returns: undefined
      }
      set_member_role: {
        Args: { _role: string; _room: string; _user: string }
        Returns: undefined
      }
      set_member_status: {
        Args: { _room: string; _status: string; _user: string }
        Returns: undefined
      }
      set_room_access_code: {
        Args: { _code: string; _room: string }
        Returns: undefined
      }
      set_room_settings: {
        Args: { _room: string; _settings: Json }
        Returns: undefined
      }
      try_uuid: { Args: { _v: string }; Returns: string }
      user_editable_room_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      user_room_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
