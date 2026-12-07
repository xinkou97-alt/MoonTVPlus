/* eslint-disable @typescript-eslint/no-explicit-any,no-console */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

import type { RegistrationInviteKeyItem } from '@/lib/admin.types';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { lockManager } from '@/lib/lock';

export const runtime = 'nodejs';

const SAFE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteKeyCode(): string {
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => SAFE_CHARSET[b % SAFE_CHARSET.length]);
  return `KEY-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}`;
}

function isOwnerUser(authInfo: ReturnType<typeof getAuthInfoFromCookie>): boolean {
  if (!authInfo || !authInfo.username) return false;
  return (
    authInfo.role === 'owner' ||
    (Boolean(process.env.USERNAME) && authInfo.username === process.env.USERNAME)
  );
}

function sortKeysDesc(keys: RegistrationInviteKeyItem[]): RegistrationInviteKeyItem[] {
  return [...keys].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function GET(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json({ error: '不支持本地存储进行秘钥管理' }, { status: 400 });
  }

  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isOwnerUser(authInfo)) {
    return NextResponse.json({ error: '仅站长可管理注册秘钥' }, { status: 403 });
  }

  const adminConfig = await getConfig();
  const keys = Array.isArray(adminConfig.SiteConfig.RegistrationInviteKeys)
    ? adminConfig.SiteConfig.RegistrationInviteKeys
    : [];

  return NextResponse.json(
    {
      ok: true,
      keys: sortKeysDesc(keys),
      enableRegistration: Boolean(adminConfig.SiteConfig.EnableRegistration),
      requireInviteCode: Boolean(adminConfig.SiteConfig.RequireRegistrationInviteCode),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json({ error: '不支持本地存储进行秘钥管理' }, { status: 400 });
  }

  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isOwnerUser(authInfo)) {
    return NextResponse.json({ error: '仅站长可管理注册秘钥' }, { status: 403 });
  }

  let body: {
    customCode?: string;
    count?: number;
    note?: string;
    autoEnable?: boolean;
  } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const customCode = typeof body.customCode === 'string' ? body.customCode.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 40) : '';
  const autoEnable = body.autoEnable === true;
  const rawCount = Number(body.count ?? 1);
  const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.trunc(rawCount), 1), 20) : 1;

  if (customCode) {
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(customCode)) {
      return NextResponse.json(
        { error: '自定义秘钥仅支持 4-64 位字母、数字、下划线或短横线' },
        { status: 400 }
      );
    }
  }

  const releaseLock = await lockManager.acquire('invite-keys:write');
  try {
    const adminConfig = await getConfig();
    const existingKeys = Array.isArray(adminConfig.SiteConfig.RegistrationInviteKeys)
      ? [...adminConfig.SiteConfig.RegistrationInviteKeys]
      : [];
    const existingSet = new Set(existingKeys.map((k) => k.code));

    const created: RegistrationInviteKeyItem[] = [];
    const now = Date.now();

    if (customCode) {
      if (existingSet.has(customCode)) {
        return NextResponse.json({ error: '该注册秘钥已存在，请换一个' }, { status: 409 });
      }
      const item: RegistrationInviteKeyItem = {
        code: customCode,
        ...(note ? { note } : {}),
        createdAt: now,
        createdBy: authInfo.username,
        used: false,
      };
      existingKeys.push(item);
      created.push(item);
    } else {
      for (let i = 0; i < count; i++) {
        let code = generateInviteKeyCode();
        let guard = 0;
        while (existingSet.has(code) && guard < 20) {
          code = generateInviteKeyCode();
          guard++;
        }
        existingSet.add(code);
        const item: RegistrationInviteKeyItem = {
          code,
          ...(note ? { note } : {}),
          createdAt: now + i,
          createdBy: authInfo.username,
          used: false,
        };
        existingKeys.push(item);
        created.push(item);
      }
    }

    adminConfig.SiteConfig.RegistrationInviteKeys = existingKeys;
    if (autoEnable) {
      adminConfig.SiteConfig.EnableRegistration = true;
      adminConfig.SiteConfig.RequireRegistrationInviteCode = true;
    }

    await db.saveAdminConfig(adminConfig);

    return NextResponse.json(
      {
        ok: true,
        created,
        keys: sortKeysDesc(existingKeys),
        enableRegistration: Boolean(adminConfig.SiteConfig.EnableRegistration),
        requireInviteCode: Boolean(adminConfig.SiteConfig.RequireRegistrationInviteCode),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('生成注册秘钥失败:', error);
    return NextResponse.json({ error: '生成注册秘钥失败' }, { status: 500 });
  } finally {
    releaseLock();
  }
}

export async function DELETE(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json({ error: '不支持本地存储进行秘钥管理' }, { status: 400 });
  }

  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isOwnerUser(authInfo)) {
    return NextResponse.json({ error: '仅站长可管理注册秘钥' }, { status: 403 });
  }

  let body: { code?: string; clearUsed?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const releaseLock = await lockManager.acquire('invite-keys:write');
  try {
    const adminConfig = await getConfig();
    const existingKeys = Array.isArray(adminConfig.SiteConfig.RegistrationInviteKeys)
      ? adminConfig.SiteConfig.RegistrationInviteKeys
      : [];

    let nextKeys = existingKeys;
    if (body.clearUsed) {
      nextKeys = existingKeys.filter((item) => !item.used);
    } else if (typeof body.code === 'string' && body.code.trim()) {
      const target = body.code.trim();
      nextKeys = existingKeys.filter((item) => item.code !== target);
    } else {
      return NextResponse.json({ error: '缺少要删除的秘钥参数' }, { status: 400 });
    }

    adminConfig.SiteConfig.RegistrationInviteKeys = nextKeys;
    await db.saveAdminConfig(adminConfig);

    return NextResponse.json(
      { ok: true, keys: sortKeysDesc(nextKeys) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('删除注册秘钥失败:', error);
    return NextResponse.json({ error: '删除注册秘钥失败' }, { status: 500 });
  } finally {
    releaseLock();
  }
}
