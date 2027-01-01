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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      study_kit_pdfs: {
        Row: { kit_id: string; pdf_id: string; owner_id: string; created_at: string }
        Insert: { kit_id: string; pdf_id: string; owner_id: string; created_at?: string }
        Update: never
        Relationships: [{
          foreignKeyName: "study_kit_pdfs_pdf_id_fkey"
          columns: ["pdf_id"]
          isOneToOne: false
          referencedRelation: "study_pdfs"
          referencedColumns: ["id"]
        }]
      }
      study_pdfs: {
        Row: { id: string; user_id: string; title: string; area: string | null; subject: string | null; size_bytes: number; ready: boolean; last_page: number; created_at: string }
        Insert: { id?: string; user_id?: string; title: string; area?: string | null; subject?: string | null; size_bytes: number }
        Update: { last_page?: number }
        Relationships: []
      }
      ai_usage: {
        Row: {
          created_at: string
          fn: string
          id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fn: string
          id?: string
          source: string
          user_id: string
        }
        Update: {
          created_at?: string
          fn?: string
          id?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      flashcard_deck_paths: {
        Row: { deck_id: string; user_id: string; path: string[] }
        ComputedFields: never
        Insert: { deck_id: string; user_id?: string; path: string[] }
        Update: { deck_id?: string; user_id?: string; path?: string[] }
        Relationships: [{
          foreignKeyName: "flashcard_deck_paths_deck_id_fkey"
          columns: ["deck_id"]
          isOneToOne: true
          referencedRelation: "flashcard_decks"
          referencedColumns: ["id"]
        }]
      }
      flashcard_decks: {
        Row: {
          area: string
          copies_count: number
          created_at: string
          description: string | null
          forked_from_id: string | null
          id: string
          image_source: string | null
          is_public: boolean
          likes_count: number
          name: string
          subject: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          area?: string
          copies_count?: number
          created_at?: string
          description?: string | null
          forked_from_id?: string | null
          id?: string
          image_source?: string | null
          is_public?: boolean
          likes_count?: number
          name: string
          subject?: string
          user_id?: string
        }
        Update: {
          area?: string
          copies_count?: number
          created_at?: string
          description?: string | null
          forked_from_id?: string | null
          id?: string
          image_source?: string | null
          is_public?: boolean
          likes_count?: number
          name?: string
          subject?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flashcard_decks_forked_from_id_fkey"
            columns: ["forked_from_id"]
            isOneToOne: false
            referencedRelation: "flashcard_decks"
            referencedColumns: ["id"]
          },
        ]
      }
      flashcard_deck_images: {
        Row: { id: string; deck_id: string; position: number; image_source: string }
        ComputedFields: never
        Insert: { id?: string; deck_id: string; position: number; image_source: string }
        Update: { id?: string; deck_id?: string; position?: number; image_source?: string }
        Relationships: [{
          foreignKeyName: "flashcard_deck_images_deck_id_fkey"
          columns: ["deck_id"]
          isOneToOne: false
          referencedRelation: "flashcard_decks"
          referencedColumns: ["id"]
        }]
      }
      flashcard_reviews: {
        Row: {
          card_id: string
          id: string
          interval_days: number
          mastery: string
          rating: string
          reviewed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          id?: string
          interval_days?: number
          mastery?: string
          rating: string
          reviewed_at?: string
          user_id?: string
        }
        Update: {
          card_id?: string
          id?: string
          interval_days?: number
          mastery?: string
          rating?: string
          reviewed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flashcard_reviews_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "flashcards"
            referencedColumns: ["id"]
          },
        ]
      }
      flashcards: {
        Row: {
          area: string
          back: string
          created_at: string
          deck_id: string
          difficulty: string | null
          ease: number
          front: string
          id: string
          image: string | null
          image_annotation: Json | null
          image_id: string | null
          image_position: number | null
          front_count: number
          back_count: number
          front_images: string[]
          back_images: string[]
          media_version: string | null
          image_side: string
          interval_days: number
          last_rating: string | null
          mastery: string
          next_due: string | null
          origin: string
          reps: number
          subject: string
          tags: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          area?: string
          back: string
          created_at?: string
          deck_id: string
          difficulty?: string | null
          ease?: number
          front: string
          id?: string
          image?: string | null
          image_annotation?: Json | null
          image_id?: string | null
          image_position?: number | null
          front_count?: number
          back_count?: number
          front_images?: string[]
          back_images?: string[]
          media_version?: string | null
          image_side?: string
          interval_days?: number
          last_rating?: string | null
          mastery?: string
          next_due?: string | null
          origin?: string
          reps?: number
          subject?: string
          tags?: string[]
          user_id?: string
        }
        Update: {
          area?: string
          back?: string
          created_at?: string
          deck_id?: string
          difficulty?: string | null
          ease?: number
          front?: string
          id?: string
          image?: string | null
          image_annotation?: Json | null
          image_id?: string | null
          image_position?: number | null
          front_count?: number
          back_count?: number
          front_images?: string[]
          back_images?: string[]
          media_version?: string | null
          image_side?: string
          interval_days?: number
          last_rating?: string | null
          mastery?: string
          next_due?: string | null
          origin?: string
          reps?: number
          subject?: string
          tags?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flashcards_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "flashcard_decks"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          bio: string
          is_public: boolean
          created_at: string
          display_name: string | null
          avatar_path: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          bio?: string
          is_public?: boolean
          created_at?: string
          display_name?: string | null
          avatar_path?: string | null
          id: string
        }
        Update: {
          bio?: string
          is_public?: boolean
          created_at?: string
          display_name?: string | null
          avatar_path?: string | null
          id?: string
        }
        Relationships: []
      }
      public_questions: {
        Row: {
          ano: number | null
          answer: string
          attention_required: boolean
          area: string
          banca: string | null
          created_at: string
          created_by: string
          explanation: string | null
          id: string
          image_presentation: NonNullable<Json>
          images: string[]
          modalidade?: string | null
          especialidade_prova?: string | null
          subtipo_prova?: string | null
          instituicao_original?: string | null
          instituicao: string | null
          institution_filter: string | null
          options: NonNullable<Json>
          statement: string
          subject: string
          tag_keys: string[]
          tags: string[]
          tipo: string
        }
        ComputedFields: never
        Insert: {
          ano?: number | null
          answer: string
          attention_required?: boolean
          area?: string
          banca?: string | null
          created_at?: string
          created_by?: string
          explanation?: string | null
          id?: string
          image_presentation?: NonNullable<Json>
          images?: string[]
          modalidade?: string | null
          especialidade_prova?: string | null
          subtipo_prova?: string | null
          instituicao_original?: string | null
          instituicao?: string | null
          institution_filter?: never
          options?: NonNullable<Json>
          statement: string
          subject: string
          tag_keys?: never
          tags?: string[]
          tipo?: string
        }
        Update: {
          ano?: number | null
          answer?: string
          attention_required?: boolean
          area?: string
          banca?: string | null
          created_at?: string
          created_by?: string
          explanation?: string | null
          id?: string
          image_presentation?: NonNullable<Json>
          images?: string[]
          modalidade?: string | null
          especialidade_prova?: string | null
          subtipo_prova?: string | null
          instituicao_original?: string | null
          instituicao?: string | null
          institution_filter?: never
          options?: NonNullable<Json>
          statement?: string
          subject?: string
          tag_keys?: never
          tags?: string[]
          tipo?: string
        }
        Relationships: []
      }
      question_filter_meta: {
        Row: {
          kind: string
          n: number
          parent: string
          value: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          n?: number
          parent?: string
          value: string
        }
        Update: {
          kind?: string
          n?: number
          parent?: string
          value?: string
        }
        Relationships: []
      }
      question_reports: {
        Row: {
          category: string
          created_at: string
          description: string | null
          id: string
          question_id: string
          resolved_at: string | null
          status: string
          user_email: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          description?: string | null
          id?: string
          question_id: string
          resolved_at?: string | null
          status?: string
          user_email?: string | null
          user_id?: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          question_id?: string
          resolved_at?: string | null
          status?: string
          user_email?: string | null
          user_id?: string
        }
        Relationships: []
      }
      questions: {
        Row: {
          ano: number | null
          answer: string | null
          area: string
          attempt: Json | null
          banca: string | null
          created_at: string
          difficulty: string | null
          explanation: string | null
          highlights: string[]
          id: string
          images: string[]
          note: string | null
          options: NonNullable<Json>
          source: string
          statement: string
          subject: string
          tags: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ano?: number | null
          answer?: string | null
          area?: string
          attempt?: Json | null
          banca?: string | null
          created_at?: string
          difficulty?: string | null
          explanation?: string | null
          highlights?: string[]
          id?: string
          images?: string[]
          note?: string | null
          options?: NonNullable<Json>
          source: string
          statement: string
          subject: string
          tags?: string[]
          user_id?: string
        }
        Update: {
          ano?: number | null
          answer?: string | null
          area?: string
          attempt?: Json | null
          banca?: string | null
          created_at?: string
          difficulty?: string | null
          explanation?: string | null
          highlights?: string[]
          id?: string
          images?: string[]
          note?: string | null
          options?: NonNullable<Json>
          source?: string
          statement?: string
          subject?: string
          tags?: string[]
          user_id?: string
        }
        Relationships: []
      }
      summary_comments: {
        Row: { id: string; summary_id: string; user_id: string; quote: string; prefix: string; suffix: string; start_offset: number; body: string; created_at: string; updated_at: string }
        ComputedFields: never
        Insert: { id?: string; summary_id: string; user_id?: string; quote: string; prefix?: string; suffix?: string; start_offset: number; body: string }
        Update: { body?: string }
        Relationships: [{ foreignKeyName: "summary_comments_summary_id_fkey"; columns: ["summary_id"]; isOneToOne: false; referencedRelation: "summaries"; referencedColumns: ["id"] }]
      }
      study_area_covers: {
        Row: { user_id: string; area_key: string; design: number; tone: number; image_path: string | null; revision: number; updated_at: string; cover_area: string | null; cover_original: boolean }
        Insert: never
        Update: never
        Relationships: []
      }
      summary_covers: {
        Row: { summary_id: string; design: number; tone: number; image_path: string | null; revision: number; updated_at: string; cover_area: string | null; cover_original: boolean }
        Insert: never
        Update: never
        Relationships: [{ foreignKeyName: "summary_covers_summary_id_fkey"; columns: ["summary_id"]; isOneToOne: true; referencedRelation: "summaries"; referencedColumns: ["id"] }]
      }
      summaries: {
        Row: {
          area: string
          content: string
          created_at: string
          id: string
          is_public: boolean
          subject: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          area: string
          content?: string
          created_at?: string
          id?: string
          is_public?: boolean
          subject: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          area?: string
          content?: string
          created_at?: string
          id?: string
          is_public?: boolean
          subject?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_answers: {
        Row: {
          answered_at: string
          bank: string
          correct: boolean
          detail: Json | null
          id: string
          question_id: string
          response: string | null
          result: string | null
          selected: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          bank: string
          correct: boolean
          detail?: Json | null
          id?: string
          question_id: string
          response?: string | null
          result?: string | null
          selected: string
          user_id?: string
        }
        Update: {
          answered_at?: string
          bank?: string
          correct?: boolean
          detail?: Json | null
          id?: string
          question_id?: string
          response?: string | null
          result?: string | null
          selected?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      caderno_my_profile_stats: { Args: { p_owner: string }; Returns: Json }
      prepare_flashcard_deck_path: {
        Args: { p_deck_id: string; p_name: string; p_area: string; p_subject: string; p_path: string[]; p_description?: string | null }
        Returns: string
      }
      summary_cover_save: {
        Args: { p_summary_id: string; p_expected_revision: number; p_design: number; p_tone: number; p_image_path?: string | null }
        Returns: { summary_id: string; design: number; tone: number; image_path: string | null; revision: number; updated_at: string; cover_area: string | null; cover_original: boolean }
      }
      study_area_cover_save: {
        Args: { p_area_key: string; p_expected_revision: number; p_design: number; p_tone: number; p_image_path: string | null; p_cover_area: string | null; p_cover_original: boolean }
        Returns: { user_id: string; area_key: string; design: number; tone: number; image_path: string | null; revision: number; updated_at: string; cover_area: string | null; cover_original: boolean }
      }
      summary_cover_save_v2: {
        Args: { p_summary_id: string; p_expected_revision: number; p_design: number; p_tone: number; p_image_path: string | null; p_cover_area: string | null; p_cover_original: boolean }
        Returns: { summary_id: string; design: number; tone: number; image_path: string | null; revision: number; updated_at: string; cover_area: string | null; cover_original: boolean }
      }
      public_catalog_version: { Args: Record<PropertyKey, never>; Returns: Json }
      public_incidence_version: { Args: Record<PropertyKey, never>; Returns: Json }
      public_incidence_rank: { Args: { p_instituicao?: string; p_ano?: number; p_modalidade?: string; p_origem?: string; p_area?: string; p_offset?: number; p_limit?: number }; Returns: Json }
      public_incidence_tags: { Args: { p_subject_area: string; p_subject: string; p_instituicao?: string; p_ano?: number; p_modalidade?: string; p_origem?: string; p_area?: string; p_offset?: number; p_limit?: number }; Returns: Json }
      public_incidence_options: { Args: { p_instituicao: string; p_ano?: number; p_modalidade?: string }; Returns: Json }
      community_material_vote_counts: { Args: { p_kind: string; p_ids: string[] }; Returns: { material_id: string; likes: number; dislikes: number; my_vote: number }[] }
      community_material_vote_set: { Args: { p_kind: string; p_id: string; p_vote: number }; Returns: Json }
      set_public_question_attention: { Args: { p_id:string; p_attention:boolean }; Returns: boolean }
      ai_collab_facets: { Args: { p_area:string|null; p_subject:string|null; p_answer:string; p_comment:string; p_attention:string }; Returns: Json }
      ai_collab_create_filtered: { Args: { p_hash:string; p_label:string; p_area:string|null; p_subject:string|null; p_answer:string; p_comment:string; p_attention:string; p_count:number|null; p_hours:number }; Returns: Json }
      ai_collab_image: { Args: { p_token:string; p_id:string; p_index:number }; Returns: Json }
      ai_collab_read_page: { Args: { p_token:string; p_after:string|null; p_limit:number }; Returns: Json }
      ai_collab_details_page: { Args: { p_grant:string; p_after:string|null; p_limit:number }; Returns: Json }
      ai_collab_areas: { Args: Record<string, never>; Returns: Json }
      ai_collab_create: { Args: { p_hash:string; p_label:string; p_area:string; p_count:number; p_hours:number }; Returns: Json }
      ai_collab_list: { Args: Record<string, never>; Returns: Json }
      ai_collab_details: { Args: { p_grant:string }; Returns: Json }
      ai_collab_revoke: { Args: { p_grant:string }; Returns: Json }
      ai_collab_decide: { Args: { p_grant:string; p_id:string; p_approve:boolean }; Returns: Json }
      ai_collab_rollback: { Args: { p_grant:string }; Returns: Json }
      ai_collab_read: { Args: { p_token:string }; Returns: Json }
      ai_collab_submit: { Args: { p_token:string; p_items:Json }; Returns: Json }
      admin_server_alerts: { Args: Record<string, never>; Returns: Json }
      admin_server_metrics: { Args: Record<string, never>; Returns: Json }
      caderno_media_register: { Args: { p_path: string }; Returns: string }
      caderno_media_delivery: { Args: { p_id: string }; Returns: string | null }
      caderno_media_retire_prepare_probe: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_url: string }; Returns: boolean }
      caderno_media_retire_wait_probe: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_retry: boolean }; Returns: Json }
      caderno_media_retire_claim: { Args: { p_token_hash: string }; Returns: Json }
      caderno_media_retire_checked: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_sha256: string }; Returns: boolean }
      caderno_media_retire_finish: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_code: string; p_link_denied: boolean }; Returns: Json }
      caderno_media_backup_claim: { Args: { p_token_hash: string }; Returns: Json }
      caderno_media_backup_digest: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_sha256: string }; Returns: boolean }
      caderno_media_backup_finish: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_code: string; p_sha256: string }; Returns: Json }
      caderno_media_job_claim: { Args: { p_token_hash: string }; Returns: Json }
      caderno_media_job_digest: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_sha256: string }; Returns: boolean }
      caderno_media_job_finish: { Args: { p_token_hash: string; p_item: string; p_lease: string; p_code: string }; Returns: Json }
      caderno_media_legacy_reserve: { Args: { p_old: string; p_new: string; p_sha256: string }; Returns: boolean }
      caderno_media_legacy_commit: { Args: { p_origin: string; p_old: string; p_new: string; p_sha256: string; p_refs: Json }; Returns: Json }
      caderno_public_catalog: { Args: Record<PropertyKey, never>; Returns: Json }
      link_study_kit_pdf: { Args: { p_kit_id: string; p_pdf_id: string }; Returns: boolean }
      finalize_study_pdf: { Args: { p_id: string }; Returns: boolean }
      get_daily_question: { Args: Record<PropertyKey, never>; Returns: Json }
      submit_daily_question: {
        Args: { p_day: string; p_question_id: string; p_answer: string; p_streak_cutoff?: number }
        Returns: Json
      }
      public_json_import_replace_batch_v1: {
        Args: { p_items: Json }
        Returns: { updated: number; unchanged: number }[]
      }
      public_json_import_candidates_v1: {
        Args: { p_keys: string[]; p_after?: string }
        Returns: { id: string; statement: string; options: Json; answer: string | null }[]
      }
      clean_public_tag: { Args: { label: string }; Returns: string }
      community_authors_v2: { Args: { p_ids: string[] }; Returns: { id: string; display_name: string | null; avatar_path: string | null }[] }
      community_authors: {
        Args: { p_ids: string[] }
        Returns: {
          display_name: string
          id: string
        }[]
      }
      find_public_duplicate_groups: {
        Args: Record<PropertyKey, never>
        Returns: {
          duplicates: number
          keep_id: string
          remove_ids: string[]
          statement: string
        }[]
      }
      fork_deck: { Args: { target_deck_id: string }; Returns: string }
      sync_offline_flashcard_review: {
        Args: { p_event_id: string; p_card_id: string; p_rating: string; p_reviewed_at: string }
        Returns: string
      }
      create_image_flashcard_deck: {
        Args: {
          p_name: string
          p_description: string | null
          p_area: string
          p_subject: string
          p_image_source: string
          p_cards: Json
        }
        Returns: string
      }
      export_public_flashcard_deck: { Args: { target_deck_id: string }; Returns: Json }
      export_flashcard_deck: { Args: { target_deck_id: string }; Returns: Json }
      append_flashcard_deck_image: {
        Args: { p_deck_id: string; p_source: string; p_cards: Json; p_image_id?: string }
        Returns: string
      }
      import_flashcard_deck_images: {
        Args: { p_deck_id: string | null; p_name: string; p_images: Json; p_cards: Json }
        Returns: string
      }
      fork_summary: { Args: { p_summary_id: string }; Returns: string }
      get_public_filter_meta: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      public_bank_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      public_question_navigation_index: {
        Args: { p_user_id: string; p_filters?: Json; p_offset?: number; p_limit?: number }
        Returns: Json
      }
      public_question_status_matches: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["user_answers"]["Row"],
            Database["public"]["Tables"]["user_answers"]["ComputedFields"]
          >
          f: Json
        }
        Returns: boolean
      }
      public_questions_page: {
        Args: { p_filters?: Json; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      public_tag_key: { Args: { label: string }; Returns: string }
      public_tag_keys: { Args: { labels: string[] }; Returns: string[] }
      reserve_ai_usage: {
        Args: { _fn: string; _source: string }
        Returns: string
      }
      scale_question_matches: {
        Args: {
          f: Json
          q: Omit<
            Database["public"]["Tables"]["public_questions"]["Row"],
            Database["public"]["Tables"]["public_questions"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      search_public_tags: {
        Args: { p_limit?: number; p_search?: string }
        Returns: {
          key: string
          label: string
        }[]
      }
      search_public_tags_scoped: {
        Args: { p_search?: string; p_limit?: number; p_areas?: string[]; p_subjects?: string[]; p_excluded?: string[] }
        Returns: { key: string; label: string }[]
      }
      simulado_pick_ids: {
        Args: { p_filters?: Json; p_n?: number; p_unanswered?: boolean }
        Returns: string[]
      }
      sync_question_attempt: {
        Args: {
          p_user_id: string
          p_event_id: string
          p_question_id: string
          p_bank: string
          p_selected: string
          p_answered_at: string
          p_ms?: number | null
          p_streak_cutoff?: number | null
        }
        Returns: string
      }
      sync_extended_question_attempt: {
        Args: {
          p_user_id: string
          p_event_id: string
          p_question_id: string
          p_bank: string
          p_selected: string
          p_answered_at: string
          p_response: string | null
          p_ms?: number | null
          p_streak_cutoff?: number | null
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "user"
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
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
