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
      about_content: {
        Row: {
          body: string
          heading: string
          id: number
          is_visible: boolean
          updated_at: string
        }
        Insert: {
          body: string
          heading: string
          id?: number
          is_visible?: boolean
          updated_at?: string
        }
        Update: {
          body?: string
          heading?: string
          id?: number
          is_visible?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      about_pillars: {
        Row: {
          created_at: string
          description: string | null
          icon: string | null
          id: string
          is_visible: boolean
          sort_order: number
          tags: string[]
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_visible?: boolean
          sort_order?: number
          tags?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_visible?: boolean
          sort_order?: number
          tags?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      education: {
        Row: {
          coursework: string[]
          created_at: string
          degree: string
          field_of_study: string | null
          gpa: number | null
          gpa_scale: number
          honors: string[]
          id: string
          institution: string
          is_visible: boolean
          location: string | null
          sort_order: number
          status_label: string | null
          updated_at: string
        }
        Insert: {
          coursework?: string[]
          created_at?: string
          degree: string
          field_of_study?: string | null
          gpa?: number | null
          gpa_scale?: number
          honors?: string[]
          id?: string
          institution: string
          is_visible?: boolean
          location?: string | null
          sort_order?: number
          status_label?: string | null
          updated_at?: string
        }
        Update: {
          coursework?: string[]
          created_at?: string
          degree?: string
          field_of_study?: string | null
          gpa?: number | null
          gpa_scale?: number
          honors?: string[]
          id?: string
          institution?: string
          is_visible?: boolean
          location?: string | null
          sort_order?: number
          status_label?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      experiences: {
        Row: {
          bullets: string[]
          created_at: string
          end_date: string | null
          id: string
          is_current: boolean
          is_visible: boolean
          kind: string
          location: string | null
          organization: string
          organization_url: string | null
          sort_order: number
          start_date: string
          tech_tags: string[]
          title: string
          updated_at: string
        }
        Insert: {
          bullets?: string[]
          created_at?: string
          end_date?: string | null
          id?: string
          is_current?: boolean
          is_visible?: boolean
          kind?: string
          location?: string | null
          organization: string
          organization_url?: string | null
          sort_order?: number
          start_date: string
          tech_tags?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          bullets?: string[]
          created_at?: string
          end_date?: string | null
          id?: string
          is_current?: boolean
          is_visible?: boolean
          kind?: string
          location?: string | null
          organization?: string
          organization_url?: string | null
          sort_order?: number
          start_date?: string
          tech_tags?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      lab_activities: {
        Row: {
          created_at: string
          description: string
          id: string
          image_url: string
          is_active: boolean
          role: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description: string
          id?: string
          image_url: string
          is_active?: boolean
          role: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          image_url?: string
          is_active?: boolean
          role?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      lab_gallery_items: {
        Row: {
          created_at: string
          description: string
          id: string
          is_active: boolean
          sort_order: number
          span: string
          title: string
          type: string
          updated_at: string | null
          url: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          span?: string
          title: string
          type?: string
          updated_at?: string | null
          url: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          span?: string
          title?: string
          type?: string
          updated_at?: string | null
          url?: string
        }
        Relationships: []
      }
      lab_photos: {
        Row: {
          alt: string | null
          caption: string | null
          created_at: string
          id: string
          image_url: string
          is_visible: boolean
          sort_order: number
          storage_path: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          alt?: string | null
          caption?: string | null
          created_at?: string
          id: string
          image_url: string
          is_visible?: boolean
          sort_order?: number
          storage_path?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          alt?: string | null
          caption?: string | null
          created_at?: string
          id?: string
          image_url?: string
          is_visible?: boolean
          sort_order?: number
          storage_path?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      portfolio_admins: {
        Row: {
          created_at: string
          email: string
          is_active: boolean
          revoked_at: string | null
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email: string
          is_active?: boolean
          revoked_at?: string | null
          role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          is_active?: boolean
          revoked_at?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      portfolio_asset_links: {
        Row: {
          asset_id: string
          created_at: string
          editorial_state: string
          entity_source_key: string
          entity_type: string
          id: string
          purpose: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          asset_id: string
          created_at?: string
          editorial_state?: string
          entity_source_key: string
          entity_type: string
          id?: string
          purpose: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          asset_id?: string
          created_at?: string
          editorial_state?: string
          entity_source_key?: string
          entity_type?: string
          id?: string
          purpose?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_asset_links_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "portfolio_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_assets: {
        Row: {
          alt_text: string
          appearance_settings: Json
          approval_state: string
          archived_at: string | null
          attribution_url: string | null
          bucket: string
          caption: string | null
          category: string
          checksum: string | null
          created_at: string
          display_name: string | null
          editorial_state: string
          file_size_bytes: number | null
          height: number | null
          id: string
          kind: string
          mime_type: string
          normalization_version: number
          normalized_height: number | null
          normalized_object_path: string | null
          normalized_width: number | null
          object_path: string
          original_filename: string | null
          page_count: number | null
          public_bucket: string | null
          public_object_path: string | null
          source_key: string
          storage_visibility: string
          updated_at: string
          version: number
          width: number | null
        }
        Insert: {
          alt_text: string
          appearance_settings?: Json
          approval_state?: string
          archived_at?: string | null
          attribution_url?: string | null
          bucket: string
          caption?: string | null
          category?: string
          checksum?: string | null
          created_at?: string
          display_name?: string | null
          editorial_state?: string
          file_size_bytes?: number | null
          height?: number | null
          id?: string
          kind: string
          mime_type: string
          normalization_version?: number
          normalized_height?: number | null
          normalized_object_path?: string | null
          normalized_width?: number | null
          object_path: string
          original_filename?: string | null
          page_count?: number | null
          public_bucket?: string | null
          public_object_path?: string | null
          source_key: string
          storage_visibility?: string
          updated_at?: string
          version?: number
          width?: number | null
        }
        Update: {
          alt_text?: string
          appearance_settings?: Json
          approval_state?: string
          archived_at?: string | null
          attribution_url?: string | null
          bucket?: string
          caption?: string | null
          category?: string
          checksum?: string | null
          created_at?: string
          display_name?: string | null
          editorial_state?: string
          file_size_bytes?: number | null
          height?: number | null
          id?: string
          kind?: string
          mime_type?: string
          normalization_version?: number
          normalized_height?: number | null
          normalized_object_path?: string | null
          normalized_width?: number | null
          object_path?: string
          original_filename?: string | null
          page_count?: number | null
          public_bucket?: string | null
          public_object_path?: string | null
          source_key?: string
          storage_visibility?: string
          updated_at?: string
          version?: number
          width?: number | null
        }
        Relationships: []
      }
      portfolio_audit_log: {
        Row: {
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: Json
          entity_id: string | null
          entity_type: string
          id: string
          operation: string
          revision_id: string | null
          source_key: string | null
        }
        Insert: {
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity_id?: string | null
          entity_type: string
          id?: string
          operation: string
          revision_id?: string | null
          source_key?: string | null
        }
        Update: {
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity_id?: string | null
          entity_type?: string
          id?: string
          operation?: string
          revision_id?: string | null
          source_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_audit_log_revision_id_fkey"
            columns: ["revision_id"]
            isOneToOne: false
            referencedRelation: "portfolio_revisions"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_credentials: {
        Row: {
          approved_credential_id: string | null
          archived_at: string | null
          created_at: string
          credential_type: string
          date_label: string
          editorial_state: string
          featured_on_home: boolean
          group_key: string
          id: string
          issuer: string
          pathway_key: string | null
          related_innovation_slug: string | null
          sort_order: number
          source_key: string
          summary: string | null
          title: string
          training_period: string | null
          updated_at: string
          verification_url: string | null
          version: number
        }
        Insert: {
          approved_credential_id?: string | null
          archived_at?: string | null
          created_at?: string
          credential_type: string
          date_label: string
          editorial_state?: string
          featured_on_home?: boolean
          group_key: string
          id?: string
          issuer: string
          pathway_key?: string | null
          related_innovation_slug?: string | null
          sort_order?: number
          source_key: string
          summary?: string | null
          title: string
          training_period?: string | null
          updated_at?: string
          verification_url?: string | null
          version?: number
        }
        Update: {
          approved_credential_id?: string | null
          archived_at?: string | null
          created_at?: string
          credential_type?: string
          date_label?: string
          editorial_state?: string
          featured_on_home?: boolean
          group_key?: string
          id?: string
          issuer?: string
          pathway_key?: string | null
          related_innovation_slug?: string | null
          sort_order?: number
          source_key?: string
          summary?: string | null
          title?: string
          training_period?: string | null
          updated_at?: string
          verification_url?: string | null
          version?: number
        }
        Relationships: []
      }
      portfolio_drafts: {
        Row: {
          base_version: number
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          payload: Json
          source_key: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          base_version?: number
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          payload: Json
          source_key: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          base_version?: number
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          payload?: Json
          source_key?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      portfolio_experiences: {
        Row: {
          additional_note: string | null
          archived_at: string | null
          created_at: string
          date_precision: string
          editorial_state: string
          end_date: string | null
          focus_areas: string[]
          id: string
          institution_logo_key: string | null
          is_current: boolean
          is_supplementary: boolean
          organization: string
          period_label: string | null
          related_project_slug: string | null
          role: string
          sort_order: number
          source_key: string
          start_date: string | null
          summary: string
          updated_at: string
          version: number
        }
        Insert: {
          additional_note?: string | null
          archived_at?: string | null
          created_at?: string
          date_precision?: string
          editorial_state?: string
          end_date?: string | null
          focus_areas?: string[]
          id?: string
          institution_logo_key?: string | null
          is_current?: boolean
          is_supplementary?: boolean
          organization: string
          period_label?: string | null
          related_project_slug?: string | null
          role: string
          sort_order?: number
          source_key: string
          start_date?: string | null
          summary: string
          updated_at?: string
          version?: number
        }
        Update: {
          additional_note?: string | null
          archived_at?: string | null
          created_at?: string
          date_precision?: string
          editorial_state?: string
          end_date?: string | null
          focus_areas?: string[]
          id?: string
          institution_logo_key?: string | null
          is_current?: boolean
          is_supplementary?: boolean
          organization?: string
          period_label?: string | null
          related_project_slug?: string | null
          role?: string
          sort_order?: number
          source_key?: string
          start_date?: string | null
          summary?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      portfolio_expertise: {
        Row: {
          archived_at: string | null
          created_at: string
          editorial_state: string
          evidence_note: string
          evidence_project_slugs: string[]
          id: string
          label: string
          skill_icons: Json
          sort_order: number
          source_key: string
          technologies: string[]
          updated_at: string
          version: number
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          editorial_state?: string
          evidence_note: string
          evidence_project_slugs?: string[]
          id?: string
          label: string
          skill_icons?: Json
          sort_order?: number
          source_key: string
          technologies?: string[]
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          editorial_state?: string
          evidence_note?: string
          evidence_project_slugs?: string[]
          id?: string
          label?: string
          skill_icons?: Json
          sort_order?: number
          source_key?: string
          technologies?: string[]
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      portfolio_innovation_details: {
        Row: {
          approved_metrics: Json | null
          contribution: string
          created_at: string
          editorial_state: string
          evaluation_summary: string | null
          evidence_links: Json
          extra_blocks: Json
          id: string
          innovation_id: string
          overview: string
          problem_and_approach: string
          recognition: string
          seo: Json
          updated_at: string
          version: number
        }
        Insert: {
          approved_metrics?: Json | null
          contribution: string
          created_at?: string
          editorial_state?: string
          evaluation_summary?: string | null
          evidence_links?: Json
          extra_blocks?: Json
          id?: string
          innovation_id: string
          overview: string
          problem_and_approach: string
          recognition: string
          seo: Json
          updated_at?: string
          version?: number
        }
        Update: {
          approved_metrics?: Json | null
          contribution?: string
          created_at?: string
          editorial_state?: string
          evaluation_summary?: string | null
          evidence_links?: Json
          extra_blocks?: Json
          id?: string
          innovation_id?: string
          overview?: string
          problem_and_approach?: string
          recognition?: string
          seo?: Json
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_innovation_details_innovation_id_fkey"
            columns: ["innovation_id"]
            isOneToOne: true
            referencedRelation: "portfolio_innovations"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_innovations: {
        Row: {
          archived_at: string | null
          category: string
          created_at: string
          date_label: string
          editorial_state: string
          event_name: string
          id: string
          organization: string
          outcome_label: string
          related_project_id: string | null
          role: string | null
          slug: string
          sort_order: number
          source_key: string
          subtitle: string | null
          summary: string
          team_context: string
          title: string
          updated_at: string
          version: number
        }
        Insert: {
          archived_at?: string | null
          category: string
          created_at?: string
          date_label: string
          editorial_state?: string
          event_name: string
          id?: string
          organization: string
          outcome_label: string
          related_project_id?: string | null
          role?: string | null
          slug: string
          sort_order?: number
          source_key: string
          subtitle?: string | null
          summary: string
          team_context: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          category?: string
          created_at?: string
          date_label?: string
          editorial_state?: string
          event_name?: string
          id?: string
          organization?: string
          outcome_label?: string
          related_project_id?: string | null
          role?: string | null
          slug?: string
          sort_order?: number
          source_key?: string
          subtitle?: string | null
          summary?: string
          team_context?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_innovations_related_project_id_fkey"
            columns: ["related_project_id"]
            isOneToOne: false
            referencedRelation: "portfolio_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_profile: {
        Row: {
          about_heading: string
          about_paragraphs: Json
          contact: Json
          created_at: string
          editorial_state: string
          education: Json
          full_name: string
          headline: string
          hero_bio: string
          hero_eyebrow: string
          id: string
          pathway_summary: Json
          section_visibility: Json
          seo: Json
          source_key: string
          updated_at: string
          verified_social_links: Json
          version: number
          wordmark: string
        }
        Insert: {
          about_heading: string
          about_paragraphs?: Json
          contact: Json
          created_at?: string
          editorial_state?: string
          education: Json
          full_name: string
          headline: string
          hero_bio: string
          hero_eyebrow: string
          id?: string
          pathway_summary: Json
          section_visibility?: Json
          seo: Json
          source_key: string
          updated_at?: string
          verified_social_links?: Json
          version?: number
          wordmark: string
        }
        Update: {
          about_heading?: string
          about_paragraphs?: Json
          contact?: Json
          created_at?: string
          editorial_state?: string
          education?: Json
          full_name?: string
          headline?: string
          hero_bio?: string
          hero_eyebrow?: string
          id?: string
          pathway_summary?: Json
          section_visibility?: Json
          seo?: Json
          source_key?: string
          updated_at?: string
          verified_social_links?: Json
          version?: number
          wordmark?: string
        }
        Relationships: []
      }
      portfolio_project_details: {
        Row: {
          approach: string
          architecture_nodes: Json
          architecture_summary: string
          contribution: string
          created_at: string
          editorial_state: string
          evidence_links: Json
          extra_blocks: Json
          id: string
          limitations: string
          overview: string
          problem: string
          project_id: string
          related_innovation_slug: string | null
          role_label: string
          seo: Json
          updated_at: string
          verified_results: string | null
          version: number
        }
        Insert: {
          approach: string
          architecture_nodes?: Json
          architecture_summary: string
          contribution: string
          created_at?: string
          editorial_state?: string
          evidence_links?: Json
          extra_blocks?: Json
          id?: string
          limitations: string
          overview: string
          problem: string
          project_id: string
          related_innovation_slug?: string | null
          role_label: string
          seo: Json
          updated_at?: string
          verified_results?: string | null
          version?: number
        }
        Update: {
          approach?: string
          architecture_nodes?: Json
          architecture_summary?: string
          contribution?: string
          created_at?: string
          editorial_state?: string
          evidence_links?: Json
          extra_blocks?: Json
          id?: string
          limitations?: string
          overview?: string
          problem?: string
          project_id?: string
          related_innovation_slug?: string | null
          role_label?: string
          seo?: Json
          updated_at?: string
          verified_results?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_project_details_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "portfolio_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_projects: {
        Row: {
          archived_at: string | null
          category_label: string
          created_at: string
          demo_url: string | null
          discipline: string
          editorial_state: string
          featured_rank: number | null
          headline: string
          id: string
          lifecycle_label: string | null
          ownership: string
          repository_url: string | null
          short_description: string
          slug: string
          sort_order: number
          source_key: string
          stack: string[]
          title: string
          updated_at: string
          version: number
        }
        Insert: {
          archived_at?: string | null
          category_label: string
          created_at?: string
          demo_url?: string | null
          discipline: string
          editorial_state?: string
          featured_rank?: number | null
          headline: string
          id?: string
          lifecycle_label?: string | null
          ownership: string
          repository_url?: string | null
          short_description: string
          slug: string
          sort_order?: number
          source_key: string
          stack?: string[]
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          category_label?: string
          created_at?: string
          demo_url?: string | null
          discipline?: string
          editorial_state?: string
          featured_rank?: number | null
          headline?: string
          id?: string
          lifecycle_label?: string | null
          ownership?: string
          repository_url?: string | null
          short_description?: string
          slug?: string
          sort_order?: number
          source_key?: string
          stack?: string[]
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      portfolio_publish_runs: {
        Row: {
          completed_at: string | null
          created_at: string
          deploy_job_id: string | null
          error_message: string | null
          id: string
          published_items_count: number
          release_revision: number
          started_at: string
          status: string
          target_mode: string
          trigger_summary: string | null
          triggered_by: string | null
          updated_at: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          deploy_job_id?: string | null
          error_message?: string | null
          id?: string
          published_items_count?: number
          release_revision: number
          started_at?: string
          status?: string
          target_mode?: string
          trigger_summary?: string | null
          triggered_by?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          deploy_job_id?: string | null
          error_message?: string | null
          id?: string
          published_items_count?: number
          release_revision?: number
          started_at?: string
          status?: string
          target_mode?: string
          trigger_summary?: string | null
          triggered_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      portfolio_release: {
        Row: {
          content_baseline: string
          created_at: string
          editorial_state: string
          id: string
          published_at: string
          release_key: string
          revision_number: number
          updated_at: string
        }
        Insert: {
          content_baseline: string
          created_at?: string
          editorial_state?: string
          id?: string
          published_at?: string
          release_key: string
          revision_number?: number
          updated_at?: string
        }
        Update: {
          content_baseline?: string
          created_at?: string
          editorial_state?: string
          id?: string
          published_at?: string
          release_key?: string
          revision_number?: number
          updated_at?: string
        }
        Relationships: []
      }
      portfolio_revisions: {
        Row: {
          change_summary: string | null
          created_at: string
          created_by: string | null
          entity_id: string
          entity_type: string
          id: string
          revision_number: number
          snapshot: Json
          source_key: string
        }
        Insert: {
          change_summary?: string | null
          created_at?: string
          created_by?: string | null
          entity_id: string
          entity_type: string
          id?: string
          revision_number: number
          snapshot: Json
          source_key: string
        }
        Update: {
          change_summary?: string | null
          created_at?: string
          created_by?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          revision_number?: number
          snapshot?: Json
          source_key?: string
        }
        Relationships: []
      }
      portfolio_slug_redirects: {
        Row: {
          created_at: string
          entity_type: string
          new_path: string
          old_path: string
          status_code: number
        }
        Insert: {
          created_at?: string
          entity_type: string
          new_path: string
          old_path: string
          status_code?: number
        }
        Update: {
          created_at?: string
          entity_type?: string
          new_path?: string
          old_path?: string
          status_code?: number
        }
        Relationships: []
      }
      project_images: {
        Row: {
          alt: string | null
          caption: string | null
          created_at: string
          id: string
          image_url: string
          project_id: string
          sort_order: number
          storage_path: string | null
        }
        Insert: {
          alt?: string | null
          caption?: string | null
          created_at?: string
          id: string
          image_url: string
          project_id: string
          sort_order?: number
          storage_path?: string | null
        }
        Update: {
          alt?: string | null
          caption?: string | null
          created_at?: string
          id?: string
          image_url?: string
          project_id?: string
          sort_order?: number
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_images_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          accent_color: string | null
          content: string | null
          created_at: string
          description: string
          icon_url: string | null
          id: string
          infographic_urls: string[]
          is_featured: boolean
          live_url: string | null
          repo_url: string | null
          slug: string
          sort_order: number
          status: string
          tech_stack: string[]
          thumbnail_url: string
          title: string
          updated_at: string
        }
        Insert: {
          accent_color?: string | null
          content?: string | null
          created_at?: string
          description: string
          icon_url?: string | null
          id?: string
          infographic_urls?: string[]
          is_featured?: boolean
          live_url?: string | null
          repo_url?: string | null
          slug: string
          sort_order?: number
          status?: string
          tech_stack?: string[]
          thumbnail_url: string
          title: string
          updated_at?: string
        }
        Update: {
          accent_color?: string | null
          content?: string | null
          created_at?: string
          description?: string
          icon_url?: string | null
          id?: string
          infographic_urls?: string[]
          is_featured?: boolean
          live_url?: string | null
          repo_url?: string | null
          slug?: string
          sort_order?: number
          status?: string
          tech_stack?: string[]
          thumbnail_url?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      site_sections: {
        Row: {
          created_at: string
          id: string
          is_visible: boolean
          section_key: string
          settings: Json | null
          sort_order: number
          subtitle: string | null
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id: string
          is_visible?: boolean
          section_key: string
          settings?: Json | null
          sort_order?: number
          subtitle?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_visible?: boolean
          section_key?: string
          settings?: Json | null
          sort_order?: number
          subtitle?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      skill_groups: {
        Row: {
          created_at: string
          id: string
          is_visible: boolean
          items: string[]
          sort_order: number
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_visible?: boolean
          items?: string[]
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_visible?: boolean
          items?: string[]
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      skills: {
        Row: {
          category: string
          color_hex: string | null
          created_at: string
          icon_name: string
          icon_url: string | null
          id: string
          is_visible: boolean
          marquee_row: number
          name: string
          paradigm: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          category: string
          color_hex?: string | null
          created_at?: string
          icon_name: string
          icon_url?: string | null
          id: string
          is_visible?: boolean
          marquee_row?: number
          name: string
          paradigm: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category?: string
          color_hex?: string | null
          created_at?: string
          icon_name?: string
          icon_url?: string | null
          id?: string
          is_visible?: boolean
          marquee_row?: number
          name?: string
          paradigm?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      portfolio_is_admin: { Args: never; Returns: boolean }
      reorder_site_sections: { Args: { ordered_keys: string[] }; Returns: Json }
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
