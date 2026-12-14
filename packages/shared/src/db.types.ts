
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "accounts": {
                  Row: {
                    "accent_color": string,"brand_name": string,"created_at": string,"currency": string,"custom_login_domain": string | null,"default_hold_days": number,"default_timezone": string,"display_code": string,"id": string,"logo_url": string | null,"name": string,"plan_id": string | null,"status": string,"two_factor_required_roles": (string)[],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accent_color"?: string,"brand_name": string,"created_at"?: string,"currency"?: string,"custom_login_domain"?: string | null,"default_hold_days"?: number,"default_timezone"?: string,"display_code": string,"id"?: string,"logo_url"?: string | null,"name": string,"plan_id"?: string | null,"status"?: string,"two_factor_required_roles"?: (string)[],"updated_at"?: string
                  }
                  Update: {
                    "accent_color"?: string,"brand_name"?: string,"created_at"?: string,"currency"?: string,"custom_login_domain"?: string | null,"default_hold_days"?: number,"default_timezone"?: string,"display_code"?: string,"id"?: string,"logo_url"?: string | null,"name"?: string,"plan_id"?: string | null,"status"?: string,"two_factor_required_roles"?: (string)[],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounts_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "account_id": string | null,"action": string,"actor_id": string,"actor_role": string,"after": Json | null,"at": string,"before": Json | null,"entity_id": string,"entity_type": string,"id": string,"ip": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"action": string,"actor_id": string,"actor_role": string,"after"?: Json | null,"at"?: string,"before"?: Json | null,"entity_id": string,"entity_type": string,"id"?: string,"ip"?: string
                  }
                  Update: {
                    "account_id"?: string | null,"action"?: string,"actor_id"?: string,"actor_role"?: string,"after"?: Json | null,"at"?: string,"before"?: Json | null,"entity_id"?: string,"entity_type"?: string,"id"?: string,"ip"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    }
                  ]
                },"domains": {
                  Row: {
                    "account_id": string,"created_at": string,"dns_verified_at": string | null,"expires_at": string | null,"id": string,"last_check_at": string | null,"name": string,"ssl_status": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"dns_verified_at"?: string | null,"expires_at"?: string | null,"id"?: string,"last_check_at"?: string | null,"name": string,"ssl_status"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"dns_verified_at"?: string | null,"expires_at"?: string | null,"id"?: string,"last_check_at"?: string | null,"name"?: string,"ssl_status"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "domains_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    }
                  ]
                },"mail_outbox": {
                  Row: {
                    "account_id": string | null,"body": string,"created_at": string,"id": string,"meta": NonNullable<Json>,"subject": string,"to_email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"meta"?: NonNullable<Json>,"subject": string,"to_email": string
                  }
                  Update: {
                    "account_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"meta"?: NonNullable<Json>,"subject"?: string,"to_email"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mail_outbox_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    }
                  ]
                },"networks": {
                  Row: {
                    "account_id": string,"allow_duplicate_conversions": boolean,"created_at": string,"default_currency": string,"display_code": string,"hold_days": number,"id": string,"last_conversion_at": string | null,"name": string,"payout_type": string,"postback_template_id": string | null,"software_type": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"allow_duplicate_conversions"?: boolean,"created_at"?: string,"default_currency"?: string,"display_code": string,"hold_days"?: number,"id"?: string,"last_conversion_at"?: string | null,"name": string,"payout_type"?: string,"postback_template_id"?: string | null,"software_type"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string,"allow_duplicate_conversions"?: boolean,"created_at"?: string,"default_currency"?: string,"display_code"?: string,"hold_days"?: number,"id"?: string,"last_conversion_at"?: string | null,"name"?: string,"payout_type"?: string,"postback_template_id"?: string | null,"software_type"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "networks_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "networks_postback_template_id_fkey"
      columns: ["postback_template_id"]
isOneToOne: false
      referencedRelation: "postback_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"offer_assignments": {
                  Row: {
                    "account_id": string,"created_at": string,"id": string,"offer_id": string,"payout_override_minor": number | null,"publisher_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"id"?: string,"offer_id": string,"payout_override_minor"?: number | null,"publisher_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"id"?: string,"offer_id"?: string,"payout_override_minor"?: number | null,"publisher_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "offer_assignments_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_assignments_offer_id_fkey"
      columns: ["offer_id"]
isOneToOne: false
      referencedRelation: "offers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_assignments_publisher_id_fkey"
      columns: ["publisher_id"]
isOneToOne: false
      referencedRelation: "publishers"
      referencedColumns: ["id"]
    }
                  ]
                },"offers": {
                  Row: {
                    "access_mode": string,"account_id": string,"archived_at": string | null,"browsers": (string)[],"caps": NonNullable<Json>,"countries": (string)[],"created_at": string,"currency": string,"days": (string)[],"default_url": string,"description": string,"device_urls": NonNullable<Json>,"devices": (string)[],"display_code": string,"domain_id": string | null,"expires_at": string | null,"fallback_url": string,"filters": NonNullable<Json>,"id": string,"landing_pages": NonNullable<Json>,"name": string,"network_id": string | null,"os": (string)[],"override_per_device": boolean,"payout_minor": number,"per_country_payouts": NonNullable<Json>,"public_id": string,"referrer": string,"revenue_minor": number,"states": (string)[],"status": string,"tags": (string)[],"timezone": string,"updated_at": string,"vertical": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_mode"?: string,"account_id": string,"archived_at"?: string | null,"browsers"?: (string)[],"caps"?: NonNullable<Json>,"countries"?: (string)[],"created_at"?: string,"currency"?: string,"days"?: (string)[],"default_url": string,"description"?: string,"device_urls"?: NonNullable<Json>,"devices"?: (string)[],"display_code": string,"domain_id"?: string | null,"expires_at"?: string | null,"fallback_url"?: string,"filters"?: NonNullable<Json>,"id"?: string,"landing_pages"?: NonNullable<Json>,"name": string,"network_id"?: string | null,"os"?: (string)[],"override_per_device"?: boolean,"payout_minor"?: number,"per_country_payouts"?: NonNullable<Json>,"public_id": string,"referrer"?: string,"revenue_minor"?: number,"states"?: (string)[],"status"?: string,"tags"?: (string)[],"timezone"?: string,"updated_at"?: string,"vertical"?: string
                  }
                  Update: {
                    "access_mode"?: string,"account_id"?: string,"archived_at"?: string | null,"browsers"?: (string)[],"caps"?: NonNullable<Json>,"countries"?: (string)[],"created_at"?: string,"currency"?: string,"days"?: (string)[],"default_url"?: string,"description"?: string,"device_urls"?: NonNullable<Json>,"devices"?: (string)[],"display_code"?: string,"domain_id"?: string | null,"expires_at"?: string | null,"fallback_url"?: string,"filters"?: NonNullable<Json>,"id"?: string,"landing_pages"?: NonNullable<Json>,"name"?: string,"network_id"?: string | null,"os"?: (string)[],"override_per_device"?: boolean,"payout_minor"?: number,"per_country_payouts"?: NonNullable<Json>,"public_id"?: string,"referrer"?: string,"revenue_minor"?: number,"states"?: (string)[],"status"?: string,"tags"?: (string)[],"timezone"?: string,"updated_at"?: string,"vertical"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "offers_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offers_domain_id_fkey"
      columns: ["domain_id"]
isOneToOne: false
      referencedRelation: "domains"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offers_network_id_fkey"
      columns: ["network_id"]
isOneToOne: false
      referencedRelation: "networks"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "ai_assistant": string,"created_at": string,"currency": string,"domain_limit": number | null,"id": string,"monthly_click_quota": number,"name": string,"price_minor": number,"publisher_limit": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_assistant"?: string,"created_at"?: string,"currency"?: string,"domain_limit"?: number | null,"id"?: string,"monthly_click_quota"?: number,"name": string,"price_minor"?: number,"publisher_limit"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "ai_assistant"?: string,"created_at"?: string,"currency"?: string,"domain_limit"?: number | null,"id"?: string,"monthly_click_quota"?: number,"name"?: string,"price_minor"?: number,"publisher_limit"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"postback_templates": {
                  Row: {
                    "created_at": string,"id": string,"macro_map": NonNullable<Json>,"software_type": string,"updated_at": string,"url_pattern": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"macro_map"?: NonNullable<Json>,"software_type": string,"updated_at"?: string,"url_pattern": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"macro_map"?: NonNullable<Json>,"software_type"?: string,"updated_at"?: string,"url_pattern"?: string
                  }
                  Relationships: [
                    
                  ]
                },"publisher_applications": {
                  Row: {
                    "account_id": string,"application_code": string,"company": string,"created_at": string,"email": string,"estimated_monthly_clicks": string,"id": string,"name": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"traffic_sources": (string)[],"updated_at": string,"website": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"application_code": string,"company": string,"created_at"?: string,"email": string,"estimated_monthly_clicks"?: string,"id"?: string,"name": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"traffic_sources"?: (string)[],"updated_at"?: string,"website"?: string
                  }
                  Update: {
                    "account_id"?: string,"application_code"?: string,"company"?: string,"created_at"?: string,"email"?: string,"estimated_monthly_clicks"?: string,"id"?: string,"name"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"traffic_sources"?: (string)[],"updated_at"?: string,"website"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "publisher_applications_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publisher_applications_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"publishers": {
                  Row: {
                    "account_id": string,"can_add_sub_publishers": boolean,"company": string,"created_at": string,"default_postback_url": string,"display_code": string,"email": string,"id": string,"last_active_at": string | null,"min_payout_minor": number,"name": string,"notes": string,"parent_publisher_id": string | null,"payout_cycle": string,"payout_method": NonNullable<Json>,"public_id": string,"status": string,"tags": (string)[],"tier": string,"type": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"can_add_sub_publishers"?: boolean,"company"?: string,"created_at"?: string,"default_postback_url"?: string,"display_code": string,"email": string,"id"?: string,"last_active_at"?: string | null,"min_payout_minor"?: number,"name": string,"notes"?: string,"parent_publisher_id"?: string | null,"payout_cycle"?: string,"payout_method"?: NonNullable<Json>,"public_id": string,"status"?: string,"tags"?: (string)[],"tier"?: string,"type"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"can_add_sub_publishers"?: boolean,"company"?: string,"created_at"?: string,"default_postback_url"?: string,"display_code"?: string,"email"?: string,"id"?: string,"last_active_at"?: string | null,"min_payout_minor"?: number,"name"?: string,"notes"?: string,"parent_publisher_id"?: string | null,"payout_cycle"?: string,"payout_method"?: NonNullable<Json>,"public_id"?: string,"status"?: string,"tags"?: (string)[],"tier"?: string,"type"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "publishers_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publishers_parent_publisher_id_fkey"
      columns: ["parent_publisher_id"]
isOneToOne: false
      referencedRelation: "publishers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publishers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"sessions": {
                  Row: {
                    "account_id": string | null,"browser": string,"created_at": string,"device": string,"id": string,"ip": string,"last_activity_at": string,"os": string,"revoked_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"browser"?: string,"created_at"?: string,"device"?: string,"id"?: string,"ip"?: string,"last_activity_at"?: string,"os"?: string,"revoked_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"browser"?: string,"created_at"?: string,"device"?: string,"id"?: string,"ip"?: string,"last_activity_at"?: string,"os"?: string,"revoked_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sessions_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"user_backup_codes": {
                  Row: {
                    "account_id": string | null,"code_hash": string,"created_at": string,"id": string,"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"code_hash": string,"created_at"?: string,"id"?: string,"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"code_hash"?: string,"created_at"?: string,"id"?: string,"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_backup_codes_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_backup_codes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"user_preferences": {
                  Row: {
                    "account_id": string | null,"offers_columns": (string)[],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"offers_columns"?: (string)[],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"offers_columns"?: (string)[],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_preferences_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "account_id": string | null,"created_at": string,"email": string,"id": string,"last_active_at": string | null,"name": string,"publisher_id": string | null,"role": string,"status": string,"totp_enabled": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"created_at"?: string,"email": string,"id": string,"last_active_at"?: string | null,"name": string,"publisher_id"?: string | null,"role": string,"status"?: string,"totp_enabled"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "account_id"?: string | null,"created_at"?: string,"email"?: string,"id"?: string,"last_active_at"?: string | null,"name"?: string,"publisher_id"?: string | null,"role"?: string,"status"?: string,"totp_enabled"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "users_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "custom_access_token_hook":
{ Args: { "event": Json }; Returns: Json
                           },
"is_platform_owner":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"jwt_account_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"jwt_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
