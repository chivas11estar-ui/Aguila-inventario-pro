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
      audits: {
        Row: {
          bodega: string | null
          cajas_fisicas: number
          cajas_sistema: number
          created_at: string
          determinante: string
          diferencia: number | null
          id: string
          notas: string | null
          producto_codigo: string
          producto_nombre: string | null
          user_id: string
        }
        Insert: {
          bodega?: string | null
          cajas_fisicas?: number
          cajas_sistema?: number
          created_at?: string
          determinante: string
          diferencia?: number | null
          id?: string
          notas?: string | null
          producto_codigo: string
          producto_nombre?: string | null
          user_id?: string
        }
        Update: {
          bodega?: string | null
          cajas_fisicas?: number
          cajas_sistema?: number
          created_at?: string
          determinante?: string
          diferencia?: number | null
          id?: string
          notas?: string | null
          producto_codigo?: string
          producto_nombre?: string | null
          user_id?: string
        }
        Relationships: []
      }
      catalog: {
        Row: {
          categoria: string | null
          codigo_barras: string
          created_at: string
          created_by: string | null
          marca: string
          nombre: string
          piezas_por_caja: number
        }
        Insert: {
          categoria?: string | null
          codigo_barras: string
          created_at?: string
          created_by?: string | null
          marca: string
          nombre: string
          piezas_por_caja?: number
        }
        Update: {
          categoria?: string | null
          codigo_barras?: string
          created_at?: string
          created_by?: string | null
          marca?: string
          nombre?: string
          piezas_por_caja?: number
        }
        Relationships: []
      }
      invitations: {
        Row: {
          code: string
          created_at: string
        }
        Insert: {
          code: string
          created_at?: string
        }
        Update: {
          code?: string
          created_at?: string
        }
        Relationships: []
      }
      legacy_users: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          determinantes: string[]
          email: string
          legacy_uid: string
          nombre_promotor: string
        }
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          determinantes?: string[]
          email: string
          legacy_uid: string
          nombre_promotor?: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          determinantes?: string[]
          email?: string
          legacy_uid?: string
          nombre_promotor?: string
        }
        Relationships: []
      }
      lots: {
        Row: {
          bodega: string
          cajas: number
          codigo_barras: string
          determinante: string
          fecha_caducidad: string | null
          id: string
          updated_at: string
        }
        Insert: {
          bodega: string
          cajas?: number
          codigo_barras: string
          determinante: string
          fecha_caducidad?: string | null
          id?: string
          updated_at?: string
        }
        Update: {
          bodega?: string
          cajas?: number
          codigo_barras?: string
          determinante?: string
          fecha_caducidad?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lots_determinante_codigo_barras_fkey"
            columns: ["determinante", "codigo_barras"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["determinante", "codigo_barras"]
          },
        ]
      }
      movements: {
        Row: {
          bodega: string | null
          bodega_destino: string | null
          cajas: number
          created_at: string
          determinante: string
          id: string
          marca: string | null
          piezas: number
          producto_codigo: string | null
          producto_nombre: string | null
          tipo: string
          user_id: string | null
          usuario: string | null
        }
        Insert: {
          bodega?: string | null
          bodega_destino?: string | null
          cajas?: number
          created_at?: string
          determinante: string
          id?: string
          marca?: string | null
          piezas?: number
          producto_codigo?: string | null
          producto_nombre?: string | null
          tipo: string
          user_id?: string | null
          usuario?: string | null
        }
        Update: {
          bodega?: string | null
          bodega_destino?: string | null
          cajas?: number
          created_at?: string
          determinante?: string
          id?: string
          marca?: string | null
          piezas?: number
          producto_codigo?: string | null
          producto_nombre?: string | null
          tipo?: string
          user_id?: string | null
          usuario?: string | null
        }
        Relationships: []
      }
      products: {
        Row: {
          codigo_barras: string
          determinante: string
          marca: string
          nombre: string
          piezas_por_caja: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          codigo_barras: string
          determinante: string
          marca: string
          nombre: string
          piezas_por_caja?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          codigo_barras?: string
          determinante?: string
          marca?: string
          nombre?: string
          piezas_por_caja?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          codigo_invitacion: string | null
          created_at: string
          determinante_activa: string | null
          email: string
          id: string
          legacy_uid: string | null
          nombre_promotor: string
        }
        Insert: {
          codigo_invitacion?: string | null
          created_at?: string
          determinante_activa?: string | null
          email: string
          id: string
          legacy_uid?: string | null
          nombre_promotor?: string
        }
        Update: {
          codigo_invitacion?: string | null
          created_at?: string
          determinante_activa?: string | null
          email?: string
          id?: string
          legacy_uid?: string | null
          nombre_promotor?: string
        }
        Relationships: []
      }
      user_stores: {
        Row: {
          created_at: string
          determinante: string
          user_id: string
        }
        Insert: {
          created_at?: string
          determinante: string
          user_id: string
        }
        Update: {
          created_at?: string
          determinante?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_legacy: {
        Args: { _email: string; _uid: string }
        Returns: undefined
      }
      invitation_exists: { Args: { _code: string }; Returns: boolean }
      is_store_member: { Args: { _det: string }; Returns: boolean }
      mover_lote: {
        Args: { _cajas: number; _destino: string; _lot: string }
        Returns: undefined
      }
      registrar_entrada: {
        Args: {
          _bodega: string
          _cajas: number
          _codigo: string
          _det: string
          _fecha: string
          _marca: string
          _nombre: string
          _ppc: number
        }
        Returns: string
      }
      registrar_salida: {
        Args: { _cajas: number; _lot: string; _piezas: number }
        Returns: number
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
