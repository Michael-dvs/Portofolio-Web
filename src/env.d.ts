/// <reference types="astro/client" />

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './lib/supabase/database.types';

export interface AdminSessionContext {
  userId: string;
  email: string;
  role: 'owner';
  isTestMode: boolean;
}

declare global {
  namespace App {
    interface Locals {
      admin: AdminSessionContext | null;
      supabase: SupabaseClient<Database> | null;
      authError?: string | null;
    }
  }
}
