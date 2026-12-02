// ─────────────────────────────────────────────────────────────────────────────
// supabaseService.ts — Supabase Auth + Direct Queries
// TriplePoker | The Sage Unicorn Studio Co., Ltd.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { OFFLINE_V1 } from '../config/releaseScope';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

// persistSession + AsyncStorage: จำ user ที่ล็อกอินแล้วข้ามการเปิดแอปใหม่ จนกว่าจะ signOut() เอง
//
// มติลุงเยาะ 2026-12-02 — GoTrueClient (ภายใน supabase-js) auto-initialize ตัวเองทันทีที่
// createClient() ถูกเรียก (ตอน module load ของไฟล์นี้ — ก่อน authStore's initAuth() จะได้รันด้วยซ้ำ)
// ถ้ามี session ค้างอยู่ใน AsyncStorage จากการ login ก่อนหน้า (เช่นเครื่อง dev/QA เก่า) แล้ว
// autoRefreshToken เป็น true จะยิง network ขอ refresh token ทันทีตอน boot โดยไม่ผ่าน OFFLINE_V1
// guard ของ initAuth() เลย — ปิดสองจุดนี้ไว้ก่อนตรงๆ ที่ config: skipAutoInitialize กัน auto-init
// (lazy init ยังทำงานได้ปกติถ้าเรียก supabase.auth.* ตรงๆ ทีหลัง ไม่กระทบตอนเปิด multiplayer คืน)
// และ autoRefreshToken กันตัว background refresh timer ที่ auto-init ตั้งไว้ · persistSession ปล่อย
// ไว้เหมือนเดิม (ไม่มีจุดไหนเรียก getSession/refreshSession ตอน OFFLINE_V1 อยู่แล้ว ไม่มีอะไรให้ persist จริง)
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: !OFFLINE_V1,
    persistSession: true,
    skipAutoInitialize: OFFLINE_V1,
    // OAuth returns tokens in the browser URL. Native uses the custom-scheme
    // callback and must not ask the web URL parser to consume it.
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// ─── Auth ─────────────────────────────────────────────────────────────────────

/** Login ด้วย Google OAuth */
export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google' });
  if (error) throw error;
}

/** Login ด้วย Facebook OAuth */
export async function signInWithFacebook(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'facebook' });
  if (error) throw error;
}

/** Logout */
export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/** ดึง Session ปัจจุบัน */
export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

/** ดึง JWT token สำหรับส่งไปยัง Backend */
export async function getAuthToken(): Promise<string | null> {
  const session = await getSession();
  return session?.access_token ?? null;
}

/** Subscribe to auth state changes */
export function onAuthStateChange(callback: (event: string, session: any) => void) {
  return supabase.auth.onAuthStateChange(callback);
}
